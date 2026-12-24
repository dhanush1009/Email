import * as XLSX from 'xlsx';
import csvParser from 'csv-parser';
import { Readable } from 'stream';
import Contact from '../models/Contact.js';
import ContactGroup from '../models/ContactGroup.js';
import ImportBatch from '../models/ImportBatch.js';
import { emailVerificationService } from './emailVerificationService.js';
import { isValidEmail } from '../utils/validators.js';
import { generateSecureToken } from '../utils/crypto.js';

export const MAX_SPREADSHEET_ROWS = 5000;

export const isValidEmailFormat = (email = '') => {
  return isValidEmail(email);
};

const parseSpreadsheetBuffer = async (buffer, filename = '') => {
  if (!buffer || buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }

  let rawRows = [];
  const ext = String(filename || '').toLowerCase();

  try {
    if (ext.endsWith('.xlsx') || ext.endsWith('.xls')) {
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      const sheetName = workbook.SheetNames?.[0];
      if (!sheetName) {
        throw new Error('Spreadsheet contains no readable worksheets.');
      }
      rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' });
    } else if (ext.endsWith('.csv')) {
      const rows = [];
      const stream = Readable.from(buffer.toString('utf-8'));
      await new Promise((resolve, reject) => {
        stream
          .pipe(csvParser())
          .on('data', (data) => {
            if (rows.length < MAX_SPREADSHEET_ROWS + 1) {
              rows.push(data);
            }
          })
          .on('end', () => {
            rawRows = rows;
            resolve();
          })
          .on('error', reject);
      });
    } else {
      throw new Error('Unsupported file type. Only .xlsx, .xls, and .csv are supported.');
    }
  } catch (err) {
    throw new Error(`Unable to parse spreadsheet: ${err.message}`);
  }

  if (rawRows.length > MAX_SPREADSHEET_ROWS) {
    throw new Error(`Spreadsheet exceeds maximum limit of ${MAX_SPREADSHEET_ROWS} rows per upload. Please split into smaller files.`);
  }

  return rawRows;
};

const normalizeKey = (key = '') => {
  return String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
};

export const excelExtractorService = {
  /**
   * Fast raw contact extractor from Excel / CSV for verification pipeline
   */
  extractRawContacts: async ({ buffer, filename }) => {
    const rawRows = await parseSpreadsheetBuffer(buffer, filename);

    if (rawRows.length === 0) return { contacts: [], allHeaders: [], ignoredColumns: [] };

    const allHeaders = Object.keys(rawRows[0] || {});
    let emailCol = null;
    let nameCol = null;
    let firstNameCol = null;
    let lastNameCol = null;
    let companyCol = null;

    for (const h of allHeaders) {
      const norm = normalizeKey(h);
      if (!emailCol && ['email', 'emailaddress', 'contactemail', 'businessemail', 'mail', 'workemail'].includes(norm)) {
        emailCol = h;
      }
      if (!nameCol && !firstNameCol) {
        if (['name', 'fullname', 'contactname', 'person', 'customername', 'leadname', 'clientname'].includes(norm)) {
          nameCol = h;
        } else if (['firstname', 'first', 'fname'].includes(norm)) {
          firstNameCol = h;
        }
      }
      if (!lastNameCol && ['lastname', 'last', 'lname', 'surname'].includes(norm)) {
        lastNameCol = h;
      }
      if (!companyCol && ['company', 'companyname', 'organization', 'org', 'businessname', 'employer', 'client'].includes(norm)) {
        companyCol = h;
      }
    }

    if (!emailCol) {
      for (const h of allHeaders) {
        const sampleValues = rawRows.slice(0, 10).map((r) => String(r[h] || '').trim());
        const matchCount = sampleValues.filter((v) => isValidEmailFormat(v)).length;
        if (matchCount >= 2 || (rawRows.length <= 2 && matchCount >= 1)) {
          emailCol = h;
          break;
        }
      }
    }

    const usedHeaders = [emailCol, nameCol, firstNameCol, lastNameCol, companyCol].filter(Boolean);
    const ignoredColumns = allHeaders.filter((h) => !usedHeaders.includes(h));

    const contacts = rawRows.map((row) => {
      let fullName = '';
      if (nameCol && row[nameCol]) {
        fullName = String(row[nameCol]).trim();
      } else {
        const f = firstNameCol ? String(row[firstNameCol] || '').trim() : '';
        const l = lastNameCol ? String(row[lastNameCol] || '').trim() : '';
        fullName = [f, l].filter(Boolean).join(' ');
      }

      return {
        name: fullName || '',
        email: emailCol ? String(row[emailCol] || '').trim() : '',
        company: companyCol ? String(row[companyCol] || '').trim() : ''
      };
    });

    return { contacts, allHeaders, ignoredColumns, emailCol, nameCol, firstNameCol, companyCol };
  },

  /**
   * Parse uploaded file, auto-detect columns, extract only Name, Email, Company,
   * validate rows and duplicates, and return an actionable preview with summary.
   */
  analyzeFile: async ({ buffer, filename, userId, customMapping = null }) => {
    const rawRows = await parseSpreadsheetBuffer(buffer, filename);

    if (rawRows.length === 0) {
      return {
        summary: { totalRows: 0, validEmails: 0, duplicateEmails: 0, invalidEmails: 0, missingNames: 0, missingCompanyNames: 0, successfullyExtracted: 0 },
        contacts: [],
        detectedColumns: {},
        allHeaders: [],
        filename
      };
    }

    const allHeaders = Object.keys(rawRows[0] || {});

    // 2. Automatic Column Detection Heuristics
    let emailCol = customMapping?.email || null;
    let nameCol = customMapping?.name || null;
    let firstNameCol = customMapping?.firstName || null;
    let lastNameCol = customMapping?.lastName || null;
    let companyCol = customMapping?.company || null;

    if (!customMapping) {
      for (const h of allHeaders) {
        const norm = normalizeKey(h);

        // Detect Email column
        if (!emailCol) {
          if (['email', 'emailaddress', 'contactemail', 'businessemail', 'mail', 'workemail'].includes(norm)) {
            emailCol = h;
          }
        }

        // Detect Name column
        if (!nameCol && !firstNameCol) {
          if (['name', 'fullname', 'contactname', 'person', 'customername', 'leadname', 'clientname'].includes(norm)) {
            nameCol = h;
          } else if (['firstname', 'first', 'fname'].includes(norm)) {
            firstNameCol = h;
          }
        }

        if (!lastNameCol) {
          if (['lastname', 'last', 'lname', 'surname'].includes(norm)) {
            lastNameCol = h;
          }
        }

        // Detect Company column
        if (!companyCol) {
          if (['company', 'companyname', 'organization', 'org', 'businessname', 'employer', 'client'].includes(norm)) {
            companyCol = h;
          }
        }
      }

      // If email column still not detected by header name, probe first 10 rows for valid email values
      if (!emailCol) {
        for (const h of allHeaders) {
          const sampleValues = rawRows.slice(0, 10).map((r) => String(r[h] || '').trim());
          const matchCount = sampleValues.filter((v) => isValidEmailFormat(v)).length;
          if (matchCount >= 2 || (rawRows.length <= 2 && matchCount >= 1)) {
            emailCol = h;
            break;
          }
        }
      }
    }

    // 3. Fetch existing database emails for duplicate detection against database
    const existingDbContacts = await Contact.find({ userId }).select('email').lean();
    const existingEmailSet = new Set(existingDbContacts.map((c) => c.email.toLowerCase().trim()));

    // 4. Extract candidates and run multi-level email verification
    const seenInFileEmails = new Set();

    const candidateRows = rawRows.map((row, index) => {
      const rawEmail = emailCol ? String(row[emailCol] || '').trim() : '';
      const cleanEmail = rawEmail.toLowerCase();

      let fullName = '';
      let fName = '';
      let lName = '';

      if (nameCol && row[nameCol]) {
        fullName = String(row[nameCol]).trim();
        const parts = fullName.split(' ');
        fName = parts[0] || '';
        lName = parts.slice(1).join(' ') || '';
      } else {
        fName = firstNameCol ? String(row[firstNameCol] || '').trim() : '';
        lName = lastNameCol ? String(row[lastNameCol] || '').trim() : '';
        fullName = [fName, lName].filter(Boolean).join(' ');
      }

      const company = companyCol ? String(row[companyCol] || '').trim() : '';
      const isMissingName = !fullName;
      const isMissingCompany = !company;

      return {
        id: `row-${index}`,
        originalRow: index + 1,
        name: fullName,
        firstName: fName,
        lastName: lName,
        email: cleanEmail || rawEmail,
        cleanEmail,
        company,
        isMissingName,
        hasMissingName: isMissingName,
        isMissingCompany,
        hasMissingCompany: isMissingCompany
      };
    });

    // Run verification concurrently in chunks of 8
    const concurrency = 8;
    const verifiedContacts = [];

    for (let i = 0; i < candidateRows.length; i += concurrency) {
      const slice = candidateRows.slice(i, i + concurrency);
      const batchRes = await Promise.all(
        slice.map(async (item) => {
          if (!item.cleanEmail) {
            return {
              ...item,
              isValid: false,
              isValidEmail: false,
              isDuplicate: false,
              status: 'Invalid',
              verificationReason: 'Missing email address',
              selected: false
            };
          }

          // Full multi-level verification (syntax, domain DNS, MX exchange, disposable, blacklist)
          const verifyResult = await emailVerificationService.verifyEmail({
            name: item.name,
            email: item.cleanEmail,
            company: item.company,
            userId,
            seenInFileSet: seenInFileEmails,
            existingDbSet: existingEmailSet
          });

          const isDeliverable = verifyResult.status === 'Valid' || (verifyResult.status === 'Role-Based' && verifyResult.mailbox === 'deliverable');
          const isInvalid = verifyResult.status === 'Invalid';
          const isDuplicateInFile = Boolean(verifyResult.status === 'Duplicate' || verifyResult.isDuplicateInFile);
          const isDuplicateInDb = Boolean(existingEmailSet.has(item.cleanEmail));
          const isDuplicate = isDuplicateInFile || isDuplicateInDb;

          return {
            ...item,
            status: verifyResult.status,
            verificationReason: verifyResult.reason || '',
            verificationProvider: verifyResult.verificationProvider || 'DNS Engine',
            verificationMethod: verifyResult.verificationMethod || 'dns_mx_smtp',
            verificationDate: verifyResult.verificationDate,
            verificationConfidence: verifyResult.verificationConfidence ?? 0,
            nextReverificationDate: verifyResult.nextReverificationDate,
            syntax: verifyResult.syntax || 'valid',
            domain: verifyResult.domain || 'valid',
            mx: verifyResult.mx || 'valid',
            mailbox: verifyResult.mailbox || 'unverified',
            mxHost: verifyResult.mxHost || '',
            isDisposable: Boolean(verifyResult.isDisposable),
            isRoleBased: Boolean(verifyResult.isRoleBased),
            spamScore: Number(verifyResult.spamScore) || 0,
            isValid: isDeliverable,
            isValidEmail: !isInvalid,
            isDuplicate,
            isDuplicateInFile,
            isDuplicateInDb,
            duplicateReason: isDuplicateInFile
              ? 'Duplicate email address within uploaded file'
              : isDuplicateInDb
              ? 'Contact already exists in your audience database (cross-file duplicate)'
              : null,
            selected: isDeliverable && !isDuplicateInFile
          };
        })
      );
      verifiedContacts.push(...batchRes);
    }

    const validEmails = verifiedContacts.filter((c) => c.status === 'Valid' || c.status === 'Role-Based').length;
    const duplicateEmails = verifiedContacts.filter((c) => c.isDuplicate).length;
    const invalidEmails = verifiedContacts.filter((c) => c.status === 'Invalid').length;
    const riskyEmails = verifiedContacts.filter((c) => c.status === 'Risky').length;
    const unknownEmails = verifiedContacts.filter((c) => c.status === 'Unknown' || c.status === 'Catch-All').length;
    const newEmails = verifiedContacts.filter((c) => !c.isDuplicate && (c.status === 'Valid' || c.status === 'Role-Based')).length;
    const missingNames = verifiedContacts.filter((c) => c.isMissingName).length;
    const missingCompanyNames = verifiedContacts.filter((c) => c.isMissingCompany).length;
    const successfullyExtracted = validEmails;

    const summary = {
      totalRows: rawRows.length,
      totalEmailsCount: rawRows.length,
      newEmails,
      validEmails,
      duplicateEmails,
      invalidEmails,
      riskyEmails,
      unknownEmails,
      missingNames,
      missingCompanyNames,
      successfullyExtracted
    };

    return {
      summary,
      contacts: verifiedContacts,
      detectedColumns: {
        email: emailCol,
        name: nameCol || (firstNameCol && lastNameCol ? `${firstNameCol} + ${lastNameCol}` : firstNameCol),
        company: companyCol
      },
      allHeaders,
      filename
    };
  },

  /**
   * Save confirmed contacts into the existing Contact management system
   */
  confirmImport: async ({ userId, contacts, group = '', category = '', filename = '' }) => {
    if (!Array.isArray(contacts) || contacts.length === 0) {
      throw new Error('No valid contacts to import.');
    }

    const batchId = `import-${Date.now()}-${generateSecureToken(4)}`;
    const assignedCategory = String(category || group || 'General').trim();
    const assignedGroup = String(group || assignedCategory).trim();
    let importedCount = 0;
    let skippedCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;
    const skippedDetails = [];

    const existingDb = await Contact.find({ userId }).select('email').lean();
    const existingSet = new Set(existingDb.map((d) => d.email.toLowerCase().trim()));
    const seenBatch = new Set();

    for (const c of contacts) {
      const cleanEmail = String(c.email || '').toLowerCase().trim();

      if (
        !cleanEmail ||
        c.status === 'Invalid' ||
        !isValidEmailFormat(cleanEmail)
      ) {
        invalidCount++;
        skippedCount++;
        skippedDetails.push({ email: cleanEmail || '(empty)', reason: 'Invalid email format or verification status' });
        continue;
      }

      if (c.isDuplicateInFile || c.status === 'Duplicate' || seenBatch.has(cleanEmail) || existingSet.has(cleanEmail)) {
        duplicateCount++;
        skippedCount++;
        skippedDetails.push({ email: cleanEmail, reason: existingSet.has(cleanEmail) ? 'Already exists in database' : 'Duplicate in file' });
        continue;
      }

      if (!c.isValid && !c.selected) {
        skippedCount++;
        skippedDetails.push({ email: cleanEmail, reason: 'Unconfirmed contact not explicitly selected' });
        continue;
      }

      seenBatch.add(cleanEmail);
      const now = new Date();

      try {
        await Contact.create({
          userId,
          email: cleanEmail,
          firstName: c.firstName || (c.name ? String(c.name).trim().split(' ')[0] : ''),
          lastName: c.lastName || (c.name ? String(c.name).trim().split(' ').slice(1).join(' ') : ''),
          company: c.company || '',
          companyName: c.company || '',
          group: assignedGroup,
          category: assignedCategory,
          unsubscribeToken: generateSecureToken(24),
          verificationStatus: c.status || 'Unknown',
          verificationReason: c.verificationReason || 'Verified via Smart Excel Import',
          verificationProvider: c.verificationProvider || 'DNS Engine',
          verificationMethod: c.verificationMethod || 'dns_mx_smtp',
          verificationDate: c.verificationDate ? new Date(c.verificationDate) : now,
          verifiedAt: c.verificationDate ? new Date(c.verificationDate) : now,
          verificationConfidence: Number(c.verificationConfidence) || 0,
          nextReverificationDate: c.nextReverificationDate ? new Date(c.nextReverificationDate) : null,
          syntaxStatus: c.syntax || 'valid',
          domainStatus: c.domain || 'valid',
          mxStatus: c.mx || 'valid',
          mailboxStatus: c.mailbox || 'unverified',
          mxRecordFound: c.mx === 'valid' || Boolean(c.mxHost),
          mxHost: c.mxHost || '',
          isDisposable: Boolean(c.isDisposable),
          isRoleBased: Boolean(c.isRoleBased),
          spamScore: Number(c.spamScore) || 0,
          importSourceFile: filename || 'Smart Excel Import',
          importBatchId: batchId,
          activityHistory: [
            {
              action: 'smart_import',
              details: `Imported from "${filename || 'Spreadsheet'}" under category "${assignedCategory}"`,
              timestamp: now
            }
          ]
        });

        existingSet.add(cleanEmail);
        importedCount++;
      } catch (insertErr) {
        if (insertErr.code === 11000) {
          duplicateCount++;
          skippedCount++;
        } else {
          skippedCount++;
          skippedDetails.push({ email: cleanEmail, reason: insertErr.message });
        }
      }
    }

    if (assignedGroup && importedCount > 0) {
      const exactGroupCount = await Contact.countDocuments({ userId, group: assignedGroup });
      await ContactGroup.findOneAndUpdate(
        { userId, name: assignedGroup },
        { userId, name: assignedGroup, contactCount: exactGroupCount },
        { upsert: true }
      );
    }

    await ImportBatch.create({
      userId,
      batchId,
      source: 'smart-import',
      filename: filename || 'Smart Excel Import',
      category: assignedCategory,
      group: assignedGroup,
      totalRows: contacts.length,
      importedCount,
      duplicateCount,
      invalidCount,
      skippedCount,
      status: importedCount > 0 ? (skippedCount > 0 ? 'partial' : 'completed') : 'failed'
    }).catch(() => {});

    return {
      importedCount,
      skippedCount,
      duplicateCount,
      invalidCount,
      skippedDetails: skippedDetails.slice(0, 50),
      batchId,
      group: assignedGroup,
      category: assignedCategory
    };
  }
};
