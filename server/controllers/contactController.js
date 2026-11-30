import Contact from '../models/Contact.js';
import ContactGroup from '../models/ContactGroup.js';
import * as XLSX from 'xlsx';
import csvParser from 'csv-parser';
import { Readable } from 'stream';
import { emailVerificationService } from '../services/emailVerificationService.js';

// Email validator regex
const isValidEmail = (email) => {
  return typeof email === 'string' && /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(email.trim());
};

export const getContacts = async (req, res) => {
  try {
    const { search, group, category, verificationStatus, page = 1, limit = 100 } = req.query;
    const query = { userId: req.user._id };

    if (group && group !== 'All') {
      query.group = { $regex: new RegExp(`^${group.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };
    }

    if (category && category !== 'All') {
      query.category = { $regex: new RegExp(`^${category}$`, 'i') };
    }

    if (verificationStatus && verificationStatus !== 'All') {
      query.verificationStatus = verificationStatus;
    }

    if (search) {
      query.$or = [
        { email: { $regex: search, $options: 'i' } },
        { firstName: { $regex: search, $options: 'i' } },
        { lastName: { $regex: search, $options: 'i' } },
        { company: { $regex: search, $options: 'i' } },
        { companyName: { $regex: search, $options: 'i' } }
      ];
    }

    const contacts = await Contact.find(query)
      .sort({ createdAt: -1 })
      .skip((Number(page) - 1) * Number(limit))
      .limit(Number(limit));

    const total = await Contact.countDocuments(query);

    return res.json({ contacts, total });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const getContact = async (req, res) => {
  try {
    const contact = await Contact.findOne({ _id: req.params.id, userId: req.user._id });
    if (!contact) return res.status(404).json({ message: 'Contact not found' });
    return res.json(contact);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const createContact = async (req, res) => {
  try {
    const { email, firstName, lastName, company, jobTitle, phone, group, category, tags, customFields } = req.body;

    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ message: 'A valid email address is required.' });
    }

    const existing = await Contact.findOne({ userId: req.user._id, email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(400).json({ message: 'A contact with this email already exists in your audience.' });
    }

    const assignedCategory = category || group || 'General';

    const contact = await Contact.create({
      userId: req.user._id,
      email: email.toLowerCase().trim(),
      firstName: firstName || '',
      lastName: lastName || '',
      company: company || '',
      companyName: company || '',
      jobTitle: jobTitle || '',
      phone: phone || '',
      group: group || assignedCategory,
      category: assignedCategory,
      tags: Array.isArray(tags) ? tags : [],
      customFields: customFields || {}
    });

    if (group) {
      await ContactGroup.findOneAndUpdate(
        { userId: req.user._id, name: group },
        { $inc: { contactCount: 1 } },
        { upsert: true }
      );
    }

    return res.status(201).json(contact);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const updateContact = async (req, res) => {
  try {
    const contact = await Contact.findOne({ _id: req.params.id, userId: req.user._id });
    if (!contact) return res.status(404).json({ message: 'Contact not found' });

    const { email, firstName, lastName, company, jobTitle, phone, group, category, tags, customFields } = req.body;

    if (email && !isValidEmail(email)) {
      return res.status(400).json({ message: 'Invalid email format' });
    }

    if (email && email.toLowerCase().trim() !== contact.email) {
      const duplicate = await Contact.findOne({ userId: req.user._id, email: email.toLowerCase().trim() });
      if (duplicate) return res.status(400).json({ message: 'Email address belongs to another contact.' });
      contact.email = email.toLowerCase().trim();
    }

    if (firstName !== undefined) contact.firstName = firstName;
    if (lastName !== undefined) contact.lastName = lastName;
    if (company !== undefined) {
      contact.company = company;
      contact.companyName = company;
    }
    if (jobTitle !== undefined) contact.jobTitle = jobTitle;
    if (phone !== undefined) contact.phone = phone;
    if (group !== undefined) {
      const trimmedGroup = typeof group === 'string' ? group.trim() : '';
      contact.group = trimmedGroup;
      if (trimmedGroup) {
        await ContactGroup.findOneAndUpdate(
          { userId: req.user._id, name: trimmedGroup },
          { $setOnInsert: { description: '' } },
          { upsert: true }
        );
      }
    }
    if (category !== undefined) contact.category = category;
    if (tags !== undefined) contact.tags = tags;
    if (customFields !== undefined) contact.customFields = customFields;
    if (req.body.isUnsubscribed !== undefined) contact.isUnsubscribed = req.body.isUnsubscribed;

    await contact.save();
    return res.json(contact);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const deleteContact = async (req, res) => {
  try {
    const contact = await Contact.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    if (!contact) return res.status(404).json({ message: 'Contact not found' });
    return res.json({ message: 'Contact deleted successfully' });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const bulkDelete = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ message: 'No contact IDs provided' });
    }
    const result = await Contact.deleteMany({ _id: { $in: ids }, userId: req.user._id });
    return res.json({ deletedCount: result.deletedCount });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const importContacts = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Please upload a CSV or Excel file.' });
    }

    const { group } = req.body;
    let records = [];

    // Parse Excel or CSV buffer
    const filename = req.file.originalname.toLowerCase();
    if (filename.endsWith('.xlsx') || filename.endsWith('.xls')) {
      const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
      const sheetName = workbook.SheetNames[0];
      records = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
    } else {
      // Parse CSV
      const rows = [];
      const stream = Readable.from(req.file.buffer.toString('utf-8'));
      await new Promise((resolve, reject) => {
        stream
          .pipe(csvParser())
          .on('data', (data) => rows.push(data))
          .on('end', () => {
            records = rows;
            resolve();
          })
          .on('error', reject);
      });
    }

    let imported = 0;
    let duplicatesSkipped = 0;
    let invalidSkipped = 0;

    for (const row of records) {
      // Normalize column header keys
      const normalized = {};
      Object.keys(row).forEach((k) => {
        const cleanKey = k.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
        normalized[cleanKey] = row[k];
      });

      const email = normalized.email || normalized.emailaddress || normalized.mail;

      if (!email || !isValidEmail(String(email).trim())) {
        invalidSkipped++;
        continue;
      }

      const cleanEmail = String(email).trim().toLowerCase();

      // Multi-level validation: syntax, domain DNS, MX record, and disposable check
      const verifyRes = await emailVerificationService.verifyEmail({
        email: cleanEmail,
        userId: req.user._id
      });

      if (verifyRes.status === 'Invalid' || verifyRes.syntax === 'invalid') {
        invalidSkipped++;
        continue;
      }

      // Check duplicate
      const existing = await Contact.findOne({ userId: req.user._id, email: cleanEmail });
      if (existing) {
        duplicatesSkipped++;
        continue;
      }

      const firstName = normalized.firstname || normalized.first || normalized.fname || '';
      const lastName = normalized.lastname || normalized.last || normalized.lname || '';
      const company = normalized.company || normalized.companyname || normalized.organization || '';
      const jobTitle = normalized.jobtitle || normalized.role || normalized.title || '';
      const phone = normalized.phone || normalized.mobile || normalized.phonenumber || '';
      const contactGroup = group || normalized.group || '';

      await Contact.create({
        userId: req.user._id,
        email: cleanEmail,
        firstName,
        lastName,
        company,
        companyName: company,
        jobTitle,
        phone,
        group: contactGroup,
        verificationStatus: verifyRes.status || 'Valid',
        verificationReason: verifyRes.reason || 'Verified on import'
      });

      imported++;
    }

    return res.json({
      imported,
      duplicatesSkipped,
      invalidSkipped,
      totalRows: records.length
    });
  } catch (err) {
    console.error('Import error:', err);
    return res.status(500).json({ message: err.message || 'Error processing spreadsheet file.' });
  }
};

export const getGroups = async (req, res) => {
  try {
    const userId = req.user._id;
    const [groups, groupCounts] = await Promise.all([
      ContactGroup.find({ userId }).sort({ name: 1 }),
      Contact.aggregate([
        { $match: { userId, group: { $exists: true, $ne: '' } } },
        { $group: { _id: '$group', count: { $sum: 1 } } }
      ])
    ]);

    const countMap = {};
    groupCounts.forEach((gc) => {
      countMap[gc._id] = gc.count;
    });

    const enrichedGroups = groups.map((g) => {
      const gObj = g.toObject ? g.toObject() : g;
      return {
        ...gObj,
        contactCount: countMap[g.name] !== undefined ? countMap[g.name] : (g.contactCount || 0)
      };
    });

    return res.json({ groups: enrichedGroups });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const createGroup = async (req, res) => {
  try {
    const { name, description, contactIds } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ message: 'Group name is required' });
    }

    const trimmedName = name.trim();
    const userId = req.user._id;

    // Find existing group (case-insensitive) or create a new one
    let group = await ContactGroup.findOne({
      userId,
      name: { $regex: new RegExp(`^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
    });

    let isNew = false;
    if (!group) {
      group = await ContactGroup.create({
        userId,
        name: trimmedName,
        description: description || '',
        contactCount: 0
      });
      isNew = true;
    } else if (description !== undefined && description !== group.description) {
      group.description = description;
      await group.save();
    }

    // If contact IDs are provided, assign them immediately to this group
    let assignedCount = 0;
    if (Array.isArray(contactIds) && contactIds.length > 0) {
      const updateResult = await Contact.updateMany(
        { _id: { $in: contactIds }, userId },
        { $set: { group: group.name } }
      );
      assignedCount = updateResult.modifiedCount;
    }

    // Refresh accurate contact count
    const totalContacts = await Contact.countDocuments({ userId, group: group.name });
    group.contactCount = totalContacts;
    await group.save();

    return res.status(isNew ? 201 : 200).json({
      group,
      assignedCount,
      totalContacts,
      message: isNew
        ? `Group "${group.name}" created successfully${assignedCount > 0 ? ` with ${assignedCount} contacts added` : ''}.`
        : `Group "${group.name}" is ready${assignedCount > 0 ? ` with ${assignedCount} contacts added` : ''}.`
    });
  } catch (err) {
    console.error('Error creating group:', err);
    return res.status(500).json({ message: err.message || 'Error creating group' });
  }
};

export const assignContactsToGroup = async (req, res) => {
  try {
    const { contactIds, groupName } = req.body;
    if (!Array.isArray(contactIds) || contactIds.length === 0) {
      return res.status(400).json({ message: 'Please select at least one contact to assign.' });
    }

    const userId = req.user._id;

    // If groupName is empty or null, remove contacts from any group
    if (!groupName || !groupName.trim()) {
      const updateResult = await Contact.updateMany(
        { _id: { $in: contactIds }, userId },
        { $set: { group: '' } }
      );
      return res.json({
        success: true,
        assignedCount: updateResult.modifiedCount,
        groupName: '',
        message: `${updateResult.modifiedCount} contact(s) removed from groups.`
      });
    }

    const trimmedName = groupName.trim();

    // Ensure group exists in ContactGroup
    let group = await ContactGroup.findOne({
      userId,
      name: { $regex: new RegExp(`^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }
    });

    if (!group) {
      group = await ContactGroup.create({
        userId,
        name: trimmedName,
        description: '',
        contactCount: 0
      });
    }

    const actualGroupName = group.name;

    const updateResult = await Contact.updateMany(
      { _id: { $in: contactIds }, userId },
      { $set: { group: actualGroupName } }
    );

    // Sync accurate contactCount
    const totalCount = await Contact.countDocuments({ userId, group: actualGroupName });
    group.contactCount = totalCount;
    await group.save();

    return res.json({
      success: true,
      assignedCount: updateResult.modifiedCount,
      groupName: actualGroupName,
      totalContacts: totalCount,
      message: `${updateResult.modifiedCount} contact(s) successfully assigned to group "${actualGroupName}".`
    });
  } catch (err) {
    console.error('Error assigning contacts to group:', err);
    return res.status(500).json({ message: err.message || 'Failed to assign contacts to group' });
  }
};

export const deleteGroup = async (req, res) => {
  try {
    const group = await ContactGroup.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    if (group) {
      // Unassign contacts that were in this group
      await Contact.updateMany(
        { userId: req.user._id, group: group.name },
        { $set: { group: '' } }
      );
    }
    return res.json({ message: 'Group removed and contacts unassigned' });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

/**
 * Get aggregated category counts and verification breakdown for Contact Page
 */
export const getCategoryStats = async (req, res) => {
  try {
    const userId = req.user._id;

    const [totalAcrossAll, categoryAgg, verificationAgg] = await Promise.all([
      Contact.countDocuments({ userId }),
      Contact.aggregate([
        { $match: { userId } },
        {
          $group: {
            _id: {
              $cond: [
                { $and: [{ $ne: ['$category', ''] }, { $ne: ['$category', null] }] },
                '$category',
                { $cond: [{ $and: [{ $ne: ['$group', ''] }, { $ne: ['$group', null] }] }, '$group', 'General'] }
              ]
            },
            count: { $sum: 1 }
          }
        },
        { $sort: { count: -1 } }
      ]),
      Contact.aggregate([
        { $match: { userId } },
        {
          $group: {
            _id: { $ifNull: ['$verificationStatus', 'Unverified'] },
            count: { $sum: 1 }
          }
        }
      ])
    ]);

    const categoryCounts = {
      'Real Estate': 0,
      'Video Editing': 0
    };

    categoryAgg.forEach((item) => {
      if (item._id) {
        categoryCounts[item._id] = item.count;
      }
    });

    const verificationCounts = {
      Valid: 0,
      Invalid: 0,
      Risky: 0,
      'Role-Based': 0,
      'Catch-All': 0,
      Unknown: 0,
      Unverified: 0
    };

    verificationAgg.forEach((item) => {
      if (item._id) {
        verificationCounts[item._id] = item.count;
      }
    });

    return res.json({
      totalAcrossAll,
      categoryCounts,
      categories: Object.keys(categoryCounts),
      verificationCounts
    });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};
