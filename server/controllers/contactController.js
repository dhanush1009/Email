import Contact from '../models/Contact.js';
import ContactGroup from '../models/ContactGroup.js';
import ImportBatch from '../models/ImportBatch.js';
import SuppressionEntry from '../models/SuppressionEntry.js';
import * as XLSX from 'xlsx';
import csvParser from 'csv-parser';
import { Readable } from 'stream';
import { emailVerificationService } from '../services/emailVerificationService.js';
import { MAX_SPREADSHEET_ROWS } from '../services/excelExtractorService.js';
import { isValidEmail, isValidObjectId, escapeRegex, clampPagination } from '../utils/validators.js';
import { generateSecureToken, safeErrorMessage } from '../utils/crypto.js';

export const getContacts = async (req, res) => {
  try {
    const { search, group, category, verificationStatus, page = 1, limit = 100 } = req.query;
    const { page: safePage, limit: safeLimit, skip } = clampPagination(page, limit, 200);
    const query = { userId: req.user._id };

    if (group && group !== 'All') {
      query.group = { $regex: new RegExp(`^${escapeRegex(group)}$`, 'i') };
    }

    if (category && category !== 'All') {
      query.category = { $regex: new RegExp(`^${escapeRegex(category)}$`, 'i') };
    }

    if (verificationStatus && verificationStatus !== 'All') {
      query.verificationStatus = String(verificationStatus);
    }

    if (search) {
      const safeSearch = escapeRegex(search);
      query.$or = [
        { email: { $regex: safeSearch, $options: 'i' } },
        { firstName: { $regex: safeSearch, $options: 'i' } },
        { lastName: { $regex: safeSearch, $options: 'i' } },
        { company: { $regex: safeSearch, $options: 'i' } },
        { companyName: { $regex: safeSearch, $options: 'i' } }
      ];
    }

    const [contacts, total] = await Promise.all([
      Contact.find(query).sort({ createdAt: -1 }).skip(skip).limit(safeLimit),
      Contact.countDocuments(query)
    ]);

    return res.json({ contacts, total, page: safePage, limit: safeLimit });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch contacts.') });
  }
};

export const getContact = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid contact ID.' });
    }
    const contact = await Contact.findOne({ _id: req.params.id, userId: req.user._id });
    if (!contact) return res.status(404).json({ message: 'Contact not found' });
    return res.json(contact);
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch contact.') });
  }
};

export const createContact = async (req, res) => {
  try {
    const { email, name, firstName, lastName, company, jobTitle, phone, group, category, tags, customFields } = req.body;
    const nameParts = typeof name === 'string' && name.trim() ? name.trim().split(/\s+/) : [];
    const resolvedFirstName = firstName !== undefined ? firstName : (nameParts[0] || '');
    const resolvedLastName = lastName !== undefined ? lastName : (nameParts.slice(1).join(' ') || '');

    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ message: 'A valid email address is required.' });
    }

    const existing = await Contact.findOne({ userId: req.user._id, email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(400).json({ message: 'A contact with this email already exists in your audience.' });
    }

    const assignedCategory = category || group || 'General';
    let finalGroupName = typeof group === 'string' ? group.trim() : '';

    if (finalGroupName) {
      let existingGroup = await ContactGroup.findOne({
        userId: req.user._id,
        name: { $regex: new RegExp(`^${escapeRegex(finalGroupName)}$`, 'i') }
      });
      if (!existingGroup) {
        existingGroup = await ContactGroup.create({
          userId: req.user._id,
          name: finalGroupName,
          description: '',
          contactCount: 0
        });
      }
      finalGroupName = existingGroup.name;
    }

    const contact = await Contact.create({
      userId: req.user._id,
      email: email.toLowerCase().trim(),
      firstName: resolvedFirstName || '',
      lastName: resolvedLastName || '',
      company: company || '',
      companyName: company || '',
      jobTitle: jobTitle || '',
      phone: phone || '',
      group: finalGroupName,
      category: assignedCategory,
      tags: Array.isArray(tags) ? tags : [],
      customFields: customFields || {}
    });

    if (finalGroupName) {
      const exactCount = await Contact.countDocuments({
        userId: req.user._id,
        group: { $regex: new RegExp(`^${escapeRegex(finalGroupName)}$`, 'i') }
      });
      await ContactGroup.updateOne(
        { userId: req.user._id, name: finalGroupName },
        { $set: { contactCount: exactCount } }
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
    const previousGroup = contact.group || '';
    if (group !== undefined) {
      let trimmedGroup = typeof group === 'string' ? group.trim() : '';
      if (trimmedGroup) {
        let groupDoc = await ContactGroup.findOne({
          userId: req.user._id,
          name: { $regex: new RegExp(`^${escapeRegex(trimmedGroup)}$`, 'i') }
        });
        if (!groupDoc) {
          groupDoc = await ContactGroup.create({
            userId: req.user._id,
            name: trimmedGroup,
            description: '',
            contactCount: 0
          });
        }
        trimmedGroup = groupDoc.name;
      }
      contact.group = trimmedGroup;
    }
    if (category !== undefined) contact.category = category;
    if (tags !== undefined) contact.tags = tags;
    if (customFields !== undefined) contact.customFields = customFields;
    if (req.body.isUnsubscribed !== undefined) contact.isUnsubscribed = req.body.isUnsubscribed;

    await contact.save();

    if (group !== undefined) {
      const groupsToSync = [previousGroup, contact.group].filter(Boolean);
      for (const grpName of new Set(groupsToSync)) {
        const cnt = await Contact.countDocuments({
          userId: req.user._id,
          group: { $regex: new RegExp(`^${escapeRegex(grpName)}$`, 'i') }
        });
        await ContactGroup.updateOne(
          { userId: req.user._id, name: { $regex: new RegExp(`^${escapeRegex(grpName)}$`, 'i') } },
          { $set: { contactCount: cnt } }
        );
      }
    }
    return res.json(contact);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

export const deleteContact = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid contact ID.' });
    }
    const contact = await Contact.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    if (!contact) return res.status(404).json({ message: 'Contact not found' });

    if (contact.group) {
      const exactCount = await Contact.countDocuments({ userId: req.user._id, group: contact.group });
      await ContactGroup.updateOne(
        { userId: req.user._id, name: contact.group },
        { $set: { contactCount: exactCount } }
      );
    }

    return res.json({ message: 'Contact deleted successfully' });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to delete contact.') });
  }
};

export const bulkDelete = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ message: 'No contact IDs provided' });
    }
    const validIds = ids.filter((id) => isValidObjectId(String(id)));
    if (validIds.length === 0) {
      return res.status(400).json({ message: 'No valid contact IDs provided.' });
    }
    const result = await Contact.deleteMany({ _id: { $in: validIds }, userId: req.user._id });
    return res.json({ deletedCount: result.deletedCount });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to bulk delete contacts.') });
  }
};

export const importContacts = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Please upload a CSV or Excel file.' });
    }

    const { group = '', category = '' } = req.body;
    let records = [];

    const filename = req.file.originalname.toLowerCase();
    if (filename.endsWith('.xlsx') || filename.endsWith('.xls')) {
      const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
      const sheetName = workbook.SheetNames?.[0];
      if (!sheetName) {
        return res.status(400).json({ message: 'Spreadsheet contains no worksheets.' });
      }
      records = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
    } else {
      const rows = [];
      const stream = Readable.from(req.file.buffer.toString('utf-8'));
      await new Promise((resolve, reject) => {
        stream
          .pipe(csvParser())
          .on('data', (data) => {
            if (rows.length < MAX_SPREADSHEET_ROWS + 1) rows.push(data);
          })
          .on('end', () => {
            records = rows;
            resolve();
          })
          .on('error', reject);
      });
    }

    if (records.length > MAX_SPREADSHEET_ROWS) {
      return res.status(400).json({ message: `Upload exceeds maximum ${MAX_SPREADSHEET_ROWS} rows per import.` });
    }

    const batchId = `contacts-${Date.now()}-${generateSecureToken(4)}`;
    const seenInFileSet = new Set();
    const existingDb = await Contact.find({ userId: req.user._id }).select('email').lean();
    const existingDbSet = new Set(existingDb.map((d) => d.email.toLowerCase().trim()));

    let imported = 0;
    let duplicatesSkipped = 0;
    let invalidSkipped = 0;

    for (const row of records) {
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

      if (seenInFileSet.has(cleanEmail) || existingDbSet.has(cleanEmail)) {
        duplicatesSkipped++;
        continue;
      }

      const verifyRes = await emailVerificationService.verifyEmail({
        email: cleanEmail,
        userId: req.user._id,
        seenInFileSet,
        existingDbSet
      });

      if (verifyRes.status === 'Invalid' || verifyRes.syntax === 'invalid') {
        invalidSkipped++;
        continue;
      }

      const firstName = normalized.firstname || normalized.first || normalized.fname || '';
      const lastName = normalized.lastname || normalized.last || normalized.lname || '';
      const company = normalized.company || normalized.companyname || normalized.organization || '';
      const jobTitle = normalized.jobtitle || normalized.role || normalized.title || '';
      const phone = normalized.phone || normalized.mobile || normalized.phonenumber || '';
      const contactGroup = String(group || normalized.group || '').trim();
      const contactCategory = String(category || normalized.category || contactGroup || 'General').trim();
      const now = new Date();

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
        category: contactCategory,
        unsubscribeToken: generateSecureToken(24),
        verificationStatus: verifyRes.status || 'Unknown',
        verificationReason: verifyRes.reason || 'Verified on import',
        verificationProvider: verifyRes.verificationProvider || 'DNS Engine',
        verificationMethod: verifyRes.verificationMethod || 'dns_mx_smtp',
        verificationDate: verifyRes.verificationDate ? new Date(verifyRes.verificationDate) : now,
        verifiedAt: now,
        verificationConfidence: verifyRes.verificationConfidence || 0,
        nextReverificationDate: verifyRes.nextReverificationDate ? new Date(verifyRes.nextReverificationDate) : null,
        importSourceFile: req.file.originalname,
        importBatchId: batchId,
        activityHistory: [{ action: 'contacts_import', details: `Imported from ${req.file.originalname}`, timestamp: now }]
      });

      existingDbSet.add(cleanEmail);
      imported++;
    }

    await ImportBatch.create({
      userId: req.user._id,
      batchId,
      source: 'contacts-import',
      filename: req.file.originalname,
      category: category || group || 'General',
      group,
      totalRows: records.length,
      importedCount: imported,
      duplicateCount: duplicatesSkipped,
      invalidCount: invalidSkipped,
      skippedCount: duplicatesSkipped + invalidSkipped,
      status: imported > 0 ? (duplicatesSkipped + invalidSkipped > 0 ? 'partial' : 'completed') : 'failed'
    }).catch(() => {});

    return res.json({
      imported,
      duplicatesSkipped,
      invalidSkipped,
      totalRows: records.length,
      batchId
    });
  } catch (err) {
    console.error('Import error:', err.message);
    return res.status(500).json({ message: safeErrorMessage(err, 'Error processing spreadsheet file.') });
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
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch category statistics.') });
  }
};

export const getImportHistory = async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const { limit: safeLimit, skip, page: safePage } = clampPagination(page, limit, 100);
    const [batches, total] = await Promise.all([
      ImportBatch.find({ userId: req.user._id }).sort({ createdAt: -1 }).skip(skip).limit(safeLimit),
      ImportBatch.countDocuments({ userId: req.user._id })
    ]);
    return res.json({ batches, total, page: safePage, limit: safeLimit });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to fetch import history.') });
  }
};

export const reactivateContacts = async (req, res) => {
  try {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ message: 'No contact IDs provided.' });
    }
    const validIds = ids.map(String).filter((id) => isValidObjectId(id));
    if (validIds.length === 0) {
      return res.status(400).json({ message: 'No valid contact IDs provided.' });
    }

    const contactsToReset = await Contact.find({ _id: { $in: validIds }, userId: req.user._id })
      .select('email')
      .lean();
    if (contactsToReset.length === 0) {
      return res.status(404).json({ message: 'No matching contacts found.' });
    }

    const emails = contactsToReset.map((c) => String(c.email || '').toLowerCase().trim()).filter(Boolean);

    const updateRes = await Contact.updateMany(
      { _id: { $in: validIds }, userId: req.user._id },
      { $set: { isBlocked: false, isBounced: false, bounceReason: '', blockedReason: '' } }
    );

    if (emails.length > 0) {
      await SuppressionEntry.deleteMany({
        userId: req.user._id,
        scope: 'user',
        reason: { $ne: 'unsubscribe' },
        email: { $in: emails }
      });
    }

    return res.json({
      message: `Reactivated ${updateRes.modifiedCount || contactsToReset.length} contact(s) for sending.`,
      reactivatedCount: updateRes.modifiedCount || 0
    });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to reactivate contacts.') });
  }
};
