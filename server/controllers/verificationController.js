import { emailVerificationService } from '../services/emailVerificationService.js';
import { excelExtractorService } from '../services/excelExtractorService.js';
import { domainHealthService } from '../services/domainHealthService.js';
import Contact from '../models/Contact.js';
import ContactGroup from '../models/ContactGroup.js';
import ImportBatch from '../models/ImportBatch.js';
import { isValidObjectId, isValidEmail } from '../utils/validators.js';
import { generateSecureToken, safeErrorMessage } from '../utils/crypto.js';

export const analyzeAndVerifyFile = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Please upload an Excel (.xlsx, .xls) or CSV (.csv) file.' });
    }

    const filename = req.file.originalname;
    const {
      contacts: rawContacts,
      allHeaders,
      ignoredColumns,
      emailCol,
      nameCol,
      firstNameCol,
      companyCol
    } = await excelExtractorService.extractRawContacts({
      buffer: req.file.buffer,
      filename
    });

    if (rawContacts.length === 0) {
      return res.status(400).json({ message: 'The uploaded file appears to be empty or contains no records.' });
    }

    const verification = await emailVerificationService.verifyBatch({
      rawContacts,
      userId: req.user._id
    });

    return res.json({
      filename,
      totalRows: rawContacts.length,
      allHeaders,
      ignoredColumns,
      detectedColumns: {
        emailCol,
        nameCol,
        firstNameCol,
        companyCol
      },
      summary: verification.summary,
      results: verification.results
    });
  } catch (err) {
    console.error('[VerificationController Error] analyzeAndVerifyFile:', err.message);
    return res.status(400).json({ message: err.message || 'Error processing email verification.' });
  }
};

export const confirmVerifiedImport = async (req, res) => {
  try {
    const {
      contacts,
      group = '',
      category = '',
      filename = 'Verified Import',
      includeRoleBased = false,
      includeRisky = false,
      includeCatchAll = false
    } = req.body;

    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({ message: 'No contacts selected for import.' });
    }

    const userId = req.user._id;
    const batchId = `verify-import-${Date.now()}-${generateSecureToken(4)}`;
    let importedCount = 0;
    let skippedCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;
    const skippedDetails = [];

    const trimmedGroup = typeof group === 'string' ? group.trim() : '';
    const trimmedCategory = typeof category === 'string' && category.trim() ? category.trim() : trimmedGroup || 'General';

    const existingDb = await Contact.find({ userId }).select('email').lean();
    const existingEmailSet = new Set(existingDb.map((c) => c.email.toLowerCase().trim()));

    for (const item of contacts) {
      const email = String(item.email || '').toLowerCase().trim();
      if (!email || !isValidEmail(email)) {
        invalidCount++;
        skippedCount++;
        skippedDetails.push({ email: email || '(empty)', reason: 'Invalid email syntax' });
        continue;
      }

      if (item.status === 'Invalid') {
        invalidCount++;
        skippedCount++;
        skippedDetails.push({ email, reason: 'Invalid syntax or non-existent MX server' });
        continue;
      }

      if (existingEmailSet.has(email) || item.status === 'Duplicate') {
        duplicateCount++;
        skippedCount++;
        skippedDetails.push({ email, reason: 'Duplicate in database or batch' });
        continue;
      }

      if (item.status === 'Role-Based' && !includeRoleBased && !item.selected) {
        skippedCount++;
        skippedDetails.push({ email, reason: 'Role-based email not approved' });
        continue;
      }

      if (item.status === 'Risky' && !includeRisky && !item.selected) {
        skippedCount++;
        skippedDetails.push({ email, reason: 'High-risk or disposable address excluded' });
        continue;
      }

      if (item.status === 'Catch-All' && !includeCatchAll && !item.selected) {
        skippedCount++;
        skippedDetails.push({ email, reason: 'Catch-All address not approved or selected' });
        continue;
      }

      if (item.status === 'Unknown' && !item.selected) {
        skippedCount++;
        skippedDetails.push({ email, reason: 'Unknown address not explicitly selected' });
        continue;
      }

      let fName = item.firstName || '';
      let lName = item.lastName || '';
      if (!fName && item.name) {
        const parts = String(item.name).trim().split(' ');
        fName = parts[0] || '';
        lName = parts.slice(1).join(' ') || '';
      }

      const now = new Date();
      await Contact.create({
        userId,
        email,
        firstName: fName,
        lastName: lName,
        company: item.company || '',
        companyName: item.company || '',
        group: trimmedGroup || trimmedCategory,
        category: trimmedCategory,
        importSourceFile: filename,
        importBatchId: batchId,
        unsubscribeToken: generateSecureToken(24),
        verificationStatus: item.status || 'Unknown',
        verificationReason: item.reason || item.verificationReason || '',
        verifiedAt: item.verificationDate ? new Date(item.verificationDate) : now,
        verificationDate: item.verificationDate ? new Date(item.verificationDate) : now,
        verificationMethod: item.verificationMethod || 'dns_mx_smtp',
        verificationConfidence: Number(item.verificationConfidence) || 0,
        nextReverificationDate: item.nextReverificationDate ? new Date(item.nextReverificationDate) : null,
        syntaxStatus: item.syntax || 'valid',
        domainStatus: item.domain || 'valid',
        mxStatus: item.mx || 'valid',
        mailboxStatus: item.mailbox || 'unverified',
        mxRecordFound: item.mx === 'valid' || Boolean(item.mxHost),
        mxHost: item.mxHost || '',
        isDisposable: Boolean(item.isDisposable),
        isRoleBased: Boolean(item.isRoleBased),
        spamScore: Number(item.spamScore) || 0,
        verificationProvider: item.verificationProvider || 'DNS Engine',
        activityHistory: [{ action: 'verified_import', details: `Imported from ${filename}`, timestamp: now }]
      });

      existingEmailSet.add(email);
      importedCount++;
    }

    if (trimmedGroup && importedCount > 0) {
      const exactCount = await Contact.countDocuments({ userId, group: trimmedGroup });
      await ContactGroup.findOneAndUpdate(
        { userId, name: trimmedGroup },
        { userId, name: trimmedGroup, contactCount: exactCount },
        { upsert: true }
      );
    }

    await ImportBatch.create({
      userId,
      batchId,
      source: 'verification',
      filename,
      category: trimmedCategory,
      group: trimmedGroup,
      totalRows: contacts.length,
      importedCount,
      duplicateCount,
      invalidCount,
      skippedCount,
      status: importedCount > 0 ? (skippedCount > 0 ? 'partial' : 'completed') : 'failed'
    }).catch(() => {});

    return res.json({
      message: `Successfully imported ${importedCount} verified contact(s) into your audience!`,
      importedCount,
      skippedCount,
      duplicateCount,
      invalidCount,
      skippedDetails,
      batchId,
      group: trimmedGroup || 'General Audience'
    });
  } catch (err) {
    console.error('[VerificationController Error] confirmVerifiedImport:', err.message);
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to save verified contacts.') });
  }
};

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
    res.setHeader('Content-Disposition', `attachment; filename="${report.filename.replace(/["\r\n]/g, '')}"`);
    return res.send(report.buffer);
  } catch (err) {
    console.error('[VerificationController Error] downloadVerificationReport:', err.message);
    return res.status(500).json({ message: 'Failed to generate verification report.' });
  }
};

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
    return res.status(500).json({ message: safeErrorMessage(err, 'Verification check failed.') });
  }
};

export const reverifyContact = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.contactId)) {
      return res.status(400).json({ message: 'Invalid contact ID.' });
    }
    const contact = await Contact.findOne({ _id: req.params.contactId, userId: req.user._id });
    if (!contact) return res.status(404).json({ message: 'Contact not found' });

    const result = await emailVerificationService.verifyEmail({
      name: `${contact.firstName || ''} ${contact.lastName || ''}`.trim(),
      email: contact.email,
      company: contact.company || contact.companyName || '',
      userId: req.user._id
    });

    const now = new Date();
    contact.verificationStatus = result.status;
    contact.verificationReason = result.reason;
    contact.verifiedAt = now;
    contact.verificationDate = now;
    contact.verificationMethod = result.verificationMethod || 'dns_mx_smtp';
    contact.verificationConfidence = result.verificationConfidence || 0;
    contact.nextReverificationDate = result.nextReverificationDate ? new Date(result.nextReverificationDate) : null;
    contact.syntaxStatus = result.syntax || 'valid';
    contact.domainStatus = result.domain || 'valid';
    contact.mxStatus = result.mx || 'valid';
    contact.mailboxStatus = result.mailbox || 'unverified';
    contact.mxRecordFound = result.mx === 'valid' || Boolean(result.mxHost);
    contact.mxHost = result.mxHost || '';
    contact.isDisposable = Boolean(result.isDisposable);
    contact.isRoleBased = Boolean(result.isRoleBased);
    contact.verificationProvider = result.verificationProvider || 'DNS Engine';

    if (!Array.isArray(contact.activityHistory)) contact.activityHistory = [];
    contact.activityHistory = [
      ...contact.activityHistory.slice(-20),
      { action: 'reverified', details: `${result.status} (${result.verificationProvider})`, timestamp: now }
    ];

    await contact.save();
    return res.json({ message: `Verification updated: ${result.status}`, contact });
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to reverify contact.') });
  }
};

export const checkDomainHealth = async (req, res) => {
  try {
    const domain = req.query.domain || req.user?.smtpSettings?.fromEmail || req.user?.email || '';
    const selector = req.query.dkimSelector || '';
    const health = await domainHealthService.checkDomainHealth(domain, selector);
    return res.json(health);
  } catch (err) {
    return res.status(500).json({ message: safeErrorMessage(err, 'Failed to check domain health.') });
  }
};
