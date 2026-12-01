import * as XLSX from 'xlsx';
import csvParser from 'csv-parser';
import { Readable } from 'stream';
import Contact from '../models/Contact.js';
import ContactGroup from '../models/ContactGroup.js';
import { emailVerificationService } from './emailVerificationService.js';

const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

export const isValidEmailFormat = (email = '') => {
  if (!email || typeof email !== 'string') return false;
  return EMAIL_REGEX.test(email.trim());
};

const normalizeKey = (key = '') => {
  return String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
};

export const excelExtractorService = {
  /**
   * Fast raw contact extractor from Excel / CSV for verification pipeline
   */
  extractRawContacts: async ({ buffer, filename }) => {
    let rawRows = [];
    const ext = filename.toLowerCase();

    if (ext.endsWith('.xlsx') || ext.endsWith('.xls')) {
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      const sheetName = workbook.SheetNames[0];
      rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' });
    } else {
      const rows = [];
      const stream = Readable.from(buffer.toString('utf-8'));
      await new Promise((resolve, reject) => {
        stream
          .pipe(csvParser())
          .on('data', (data) => rows.push(data))
          .on('end', () => {
            rawRows = rows;
            resolve();
          })
          .on('error', reject);
      });
    }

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

    return { contacts, allHeaders, ignoredColumns, emailCol, nameCol, companyCol };
  },

  /**
   * Parse uploaded file, auto-detect columns, extract only Name, Email, Company,
   * validate rows and duplicates, and return an actionable preview with summary.
   */
  analyzeFile: async ({ buffer, filename, userId, customMapping = null }) => {
    let rawRows = [];
    const ext = filename.toLowerCase();

    // 1. Parse Excel or CSV
    if (ext.endsWith('.xlsx') || ext.endsWith('.xls')) {
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      const sheetName = workbook.SheetNames[0];
      rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' });
    } else {
      const rows = [];
      const stream = Readable.from(buffer.toString('utf-8'));
      await new Promise((resolve, reject) => {
        stream
          .pipe(csvParser())
          .on('data', (data) => rows.push(data))
          .on('end', () => {
            rawRows = rows;
            resolve();
          })
          .on('error', reject);
      });
    }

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
            isValid: isDeliverable,
            isValidEmail: !isInvalid,
            isDuplicate,
            isDuplicateInFile,
            isDuplicateInDb,
            duplicateReason: isDuplicateInFile
              ? 'Duplicate email address within uploaded file'
              : isDuplicateInDb
              ? 'Contact already exists in your audience database'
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

    const batchId = `import-${Date.now()}`;
    const assignedCategory = category || group || 'General';
    let importedCount = 0;
    let skippedCount = 0;

    for (const c of contacts) {
      // STRICT REQUIREMENT: Never import Invalid or in-file duplicate emails.
      // Allow Valid emails or explicitly user-selected deliverable/unconfirmed contacts.
      if (
        !c.email ||
        c.status === 'Invalid' ||
        c.isDuplicateInFile ||
        c.status === 'Duplicate' ||
        (!c.isValid && !c.selected) ||
        !isValidEmailFormat(c.email)
      ) {
        skippedCount++;
        continue;
      }

      const cleanEmail = c.email.toLowerCase().trim();

      // Check duplicate against database
      const existing = await Contact.findOne({ userId, email: cleanEmail });
      if (existing) {
        skippedCount++;
        continue;
      }

      await Contact.create({
        userId,
        email: cleanEmail,
        firstName: c.firstName || (c.name ? c.name.split(' ')[0] : ''),
        lastName: c.lastName || (c.name ? c.name.split(' ').slice(1).join(' ') : ''),
        company: c.company || '',
        companyName: c.company || '',
        group: group || assignedCategory,
        category: assignedCategory,
        verificationStatus: c.status || 'Valid',
        verificationReason: c.verificationReason || 'Verified via Smart Excel Import',
        importSourceFile: filename || 'Smart Excel Import',
        importBatchId: batchId
      });

      importedCount++;
    }

    // Update or create group count accurately if assigned
    if (group && importedCount > 0) {
      const exactGroupCount = await Contact.countDocuments({ userId, group });
      await ContactGroup.findOneAndUpdate(
        { userId, name: group },
        { contactCount: exactGroupCount },
        { upsert: true }
      );
    }

    return {
      importedCount,
      skippedCount,
      batchId,
      group,
      category: assignedCategory
    };
  }
};
