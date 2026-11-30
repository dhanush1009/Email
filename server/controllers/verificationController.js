import { emailVerificationService } from '../services/emailVerificationService.js';
import { excelExtractorService } from '../services/excelExtractorService.js';
import Contact from '../models/Contact.js';
import ContactGroup from '../models/ContactGroup.js';

/**
 * 1. Upload & Analyze File (Verify DNS/MX, syntax, disposable, role-based, spam risk)
 * Crucial Rule: Does NOT save contacts to database!
 */
export const analyzeAndVerifyFile = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Please upload an Excel (.xlsx, .xls) or CSV (.csv) file.' });
    }

    const filename = req.file.originalname;
    const { contacts: rawContacts, allHeaders, ignoredColumns } = await excelExtractorService.extractRawContacts({
      buffer: req.file.buffer,
      filename
    });

    if (rawContacts.length === 0) {
      return res.status(400).json({ message: 'The uploaded file appears to be empty or contains no records.' });
    }

    // Run batch verification pipeline
    const verification = await emailVerificationService.verifyBatch({
      rawContacts,
      userId: req.user._id
    });

    return res.json({
      filename,
      totalRows: rawContacts.length,
      allHeaders,
      ignoredColumns,
      summary: verification.summary,
      results: verification.results
    });
  } catch (err) {
    console.error('[VerificationController Error] analyzeAndVerifyFile:', err);
    return res.status(500).json({ message: err.message || 'Error processing email verification.' });
  }
};

/**
 * 2. Confirm & Import Approved Contacts
 * Enforces strict import rules:
 * - Valid: Imported
 * - Invalid: Strictly blocked
 * - Duplicate: Excluded
 * - Risky: Excluded unless explicitly reviewed/unlocked
 * - Role-Based: Excluded unless explicitly approved
 */
export const confirmVerifiedImport = async (req, res) => {
  try {
    const { contacts, group = '', category = '', filename = 'Verified Import', includeRoleBased = false, includeRisky = false } = req.body;

    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({ message: 'No contacts selected for import.' });
    }

    const userId = req.user._id;
    const batchId = `verify-import-${Date.now()}`;
    let importedCount = 0;
    let skippedCount = 0;
    const skippedDetails = [];

    // Ensure group exists if specified
    if (group && typeof group === 'string' && group.trim()) {
      await ContactGroup.findOneAndUpdate(
        { userId, name: group.trim() },
        { userId, name: group.trim() },
        { upsert: true }
      );
    }

    // Existing database emails
    const existingDb = await Contact.find({ userId }).select('email').lean();
    const existingEmailSet = new Set(existingDb.map((c) => c.email.toLowerCase().trim()));

    for (const item of contacts) {
      const email = String(item.email || '').toLowerCase().trim();
      if (!email) {
        skippedCount++;
        continue;
      }

      // Rule: Never import Invalid emails
      if (item.status === 'Invalid') {
        skippedCount++;
        skippedDetails.push({ email, reason: 'Invalid syntax or non-existent MX server' });
        continue;
      }

      // Rule: Never import Duplicates
      if (existingEmailSet.has(email) || item.status === 'Duplicate') {
        skippedCount++;
        skippedDetails.push({ email, reason: 'Duplicate in database or batch' });
        continue;
      }

      // Rule: Role-Based requires approval
      if (item.status === 'Role-Based' && !includeRoleBased && !item.selected) {
        skippedCount++;
        skippedDetails.push({ email, reason: 'Role-based email not approved' });
        continue;
      }

      // Rule: Risky requires explicit unlock
      if (item.status === 'Risky' && !includeRisky && !item.selected) {
        skippedCount++;
        skippedDetails.push({ email, reason: 'High-risk or disposable address excluded' });
        continue;
      }

      // Rule: Catch-All requires explicit selection
      if (item.status === 'Catch-All' && !item.selected) {
        skippedCount++;
        skippedDetails.push({ email, reason: 'Catch-all domain address not explicitly selected' });
        continue;
      }

      // Rule: Unknown requires explicit selection
      if (item.status === 'Unknown' && !item.selected) {
        skippedCount++;
        skippedDetails.push({ email, reason: 'Unverified mailbox status not explicitly selected' });
        continue;
      }

      // Split name if first/last not explicitly present
      let fName = item.firstName || '';
      let lName = item.lastName || '';
      if (!fName && item.name) {
        const parts = String(item.name).trim().split(' ');
        fName = parts[0] || '';
        lName = parts.slice(1).join(' ') || '';
      }

      await Contact.create({
        userId,
        email,
        firstName: fName,
        lastName: lName,
        company: item.company || '',
        companyName: item.company || '',
        group: group ? group.trim() : (category ? category.trim() : ''),
        category: category ? category.trim() : (group ? group.trim() : 'General'),
        importSourceFile: filename,
        importBatchId: batchId,
        verificationStatus: item.status,
        verificationReason: item.reason || '',
        verifiedAt: new Date(),
        syntaxStatus: item.syntax || 'valid',
        domainStatus: item.domain || 'valid',
        mxStatus: item.mx || 'valid',
        mailboxStatus: item.mailbox || 'unverified',
        mxRecordFound: item.mx === 'valid' || Boolean(item.mxHost),
        mxHost: item.mxHost || '',
        isDisposable: Boolean(item.isDisposable),
        isRoleBased: Boolean(item.isRoleBased),
        spamScore: Number(item.spamScore) || 0,
        verificationProvider: item.verificationProvider || 'DNS Engine'
      });

      existingEmailSet.add(email);
      importedCount++;
    }

    return res.json({
      message: `Successfully imported ${importedCount} verified contact(s) into your audience!`,
      importedCount,
      skippedCount,
      skippedDetails,
      group: group ? group.trim() : 'General Audience'
    });
  } catch (err) {
    console.error('[VerificationController Error] confirmVerifiedImport:', err);
    return res.status(500).json({ message: err.message || 'Failed to save verified contacts.' });
  }
};

/**
 * 3. Generate & Download Verification Report
 */
export const downloadVerificationReport = async (req, res) => {
  try {
    const { results, format = 'xlsx', filename = 'Email_Verification_Report' } = req.body;

    if (!Array.isArray(results) || results.length === 0) {
      return res.status(400).json({ message: 'No verification results provided to generate report.' });
    }

    const report = emailVerificationService.generateReport({
      results,
      filename,
      format
    });

    res.setHeader('Content-Type', report.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
    return res.send(report.buffer);
  } catch (err) {
    console.error('[VerificationController Error] downloadVerificationReport:', err);
    return res.status(500).json({ message: 'Failed to generate verification report.' });
  }
};

/**
 * 4. Verify Single Email On-Demand
 */
export const verifySingleEmail = async (req, res) => {
  try {
    const { email, name = '', company = '' } = req.body;
    if (!email) {
      return res.status(400).json({ message: 'Please provide an email address to verify.' });
    }

    const result = await emailVerificationService.verifyEmail({
      name,
      email,
      company,
      userId: req.user._id
    });

    return res.json(result);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};

/**
 * 5. Reverify Existing Contact in Database
 */
export const reverifyContact = async (req, res) => {
  try {
    const contact = await Contact.findOne({ _id: req.params.contactId, userId: req.user._id });
    if (!contact) return res.status(404).json({ message: 'Contact not found' });

    const result = await emailVerificationService.verifyEmail({
      name: `${contact.firstName || ''} ${contact.lastName || ''}`.trim(),
      email: contact.email,
      company: contact.company || contact.companyName || '',
      userId: req.user._id
    });

    contact.verificationStatus = result.status;
    contact.verificationReason = result.reason;
    contact.verifiedAt = new Date();
    contact.syntaxStatus = result.syntax || 'valid';
    contact.domainStatus = result.domain || 'valid';
    contact.mxStatus = result.mx || 'valid';
    contact.mailboxStatus = result.mailbox || 'unverified';
    contact.mxRecordFound = result.mx === 'valid' || Boolean(result.mxHost);
    contact.mxHost = result.mxHost || '';
    contact.isDisposable = Boolean(result.isDisposable);
    contact.isRoleBased = Boolean(result.isRoleBased);
    contact.spamScore = Number(result.spamScore) || 0;
    contact.verificationProvider = result.verificationProvider || 'DNS Engine';
    await contact.save();

    return res.json({
      message: `Contact verification completed: ${result.status}`,
      contact,
      result
    });
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
};
