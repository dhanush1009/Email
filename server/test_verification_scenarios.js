import { emailVerificationService } from './services/emailVerificationService.js';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config();

console.log('====================================================');
console.log('🧪 RUNNING COMPREHENSIVE EMAIL VERIFICATION TEST SUITE');
console.log('====================================================\n');

let passCount = 0;
let failCount = 0;

function assert(condition, testName, details = '') {
  if (condition) {
    console.log(`✅ [PASS] ${testName}`);
    passCount++;
  } else {
    console.error(`❌ [FAIL] ${testName}: ${details}`);
    failCount++;
  }
}

async function runTests() {
  const seenInFileSet = new Set();
  const existingDbSet = new Set(['existing.user@company.com']);

  // ----------------------------------------------------
  // Scenario 1: Malformed Syntax Address
  // ----------------------------------------------------
  console.log('\n--- Scenario 1: Malformed Address Format ---');
  const res1 = await emailVerificationService.verifyEmail({
    email: 'bad-syntax-no-at-sign',
    name: 'Bad Syntax User',
    seenInFileSet,
    existingDbSet
  });
  assert(res1.status === 'Invalid', 'Malformed address marked Invalid', `Got ${res1.status}`);
  assert(res1.syntax === 'invalid', 'Syntax status is invalid', `Got ${res1.syntax}`);
  assert(res1.canImport === false, 'Cannot import invalid syntax', `canImport: ${res1.canImport}`);
  assert(res1.mailbox === 'skipped', 'Mailbox check skipped for invalid syntax', `Got ${res1.mailbox}`);

  const res1b = await emailVerificationService.verifyEmail({
    email: 'double@@dot..com',
    name: 'Consecutive Dots',
    seenInFileSet,
    existingDbSet
  });
  assert(res1b.status === 'Invalid', 'Consecutive dots marked Invalid', `Got ${res1b.status}`);

  // ----------------------------------------------------
  // Scenario 2: Non-Existent Domain (NXDOMAIN)
  // ----------------------------------------------------
  console.log('\n--- Scenario 2: Non-Existent Domain (NXDOMAIN) ---');
  const res2 = await emailVerificationService.verifyEmail({
    email: 'nobody@nxdomain999888xyz123abc.com',
    name: 'NXDOMAIN User',
    seenInFileSet,
    existingDbSet
  });
  assert(res2.status === 'Invalid', 'NXDOMAIN marked Invalid', `Got ${res2.status}`);
  assert(res2.syntax === 'valid', 'Syntax is valid', `Got ${res2.syntax}`);
  assert(res2.domain === 'invalid', 'Domain status is invalid', `Got ${res2.domain}`);
  assert(res2.mx === 'invalid', 'MX status is invalid', `Got ${res2.mx}`);
  assert(res2.canImport === false, 'Cannot import NXDOMAIN address', `canImport: ${res2.canImport}`);

  // ----------------------------------------------------
  // Scenario 3: Known Disposable Email
  // ----------------------------------------------------
  console.log('\n--- Scenario 3: Known Disposable Email ---');
  const res3 = await emailVerificationService.verifyEmail({
    email: 'tempuser123@mailinator.com',
    name: 'Disposable User',
    seenInFileSet,
    existingDbSet
  });
  assert(res3.status === 'Risky', 'Disposable domain marked Risky', `Got ${res3.status}`);
  assert(res3.isDisposable === true, 'isDisposable flag is true', `isDisposable: ${res3.isDisposable}`);
  assert(res3.canImport === false, 'Cannot import Risky without unlock', `canImport: ${res3.canImport}`);
  assert(res3.mailbox === 'risky', 'Mailbox marked risky', `Got ${res3.mailbox}`);

  // ----------------------------------------------------
  // Scenario 4: Non-Existent Mailbox at Real Domain (No API Configured)
  // CRITICAL REQUIREMENT: Must be UNKNOWN, NEVER VALID!
  // ----------------------------------------------------
  console.log('\n--- Scenario 4: Non-Existent Mailbox at Real Domain (No API Configured) ---');
  // Temporarily ensure API key is unset
  const originalApiKey = process.env.EMAIL_VERIFY_API_KEY;
  delete process.env.EMAIL_VERIFY_API_KEY;

  const res4 = await emailVerificationService.verifyEmail({
    email: 'nonexistentuser999888777666@gmail.com',
    name: 'Unverified Mailbox User',
    seenInFileSet,
    existingDbSet
  });
  assert(res4.status === 'Unknown', 'Unverified mailbox at real domain marked UNKNOWN (NEVER VALID!)', `Got ${res4.status}`);
  assert(res4.status !== 'Valid', 'CRITICAL BUG CHECK: Must NOT be Valid!', `Got ${res4.status}`);
  assert(res4.syntax === 'valid', 'Syntax is valid', `Got ${res4.syntax}`);
  assert(res4.domain === 'valid', 'Domain is valid', `Got ${res4.domain}`);
  assert(res4.mx === 'valid', 'MX is valid', `Got ${res4.mx}`);
  assert(res4.mailbox === 'unverified', 'Mailbox is unverified', `Got ${res4.mailbox}`);
  assert(res4.canImport === false, 'Cannot import UNKNOWN by default', `canImport: ${res4.canImport}`);

  // ----------------------------------------------------
  // Scenario 5: External Provider Confirmed Invalid / Undeliverable
  // ----------------------------------------------------
  console.log('\n--- Scenario 5: Provider Confirms Non-Existent Mailbox (Undeliverable) ---');
  // Mock external provider check to simulate undeliverable response
  const originalCheckExternal = emailVerificationService.checkExternalProvider;
  emailVerificationService.checkExternalProvider = async (email) => ({
    configured: true,
    providerName: 'ZeroBounce',
    deliverability: 'UNDELIVERABLE',
    mailbox: 'undeliverable',
    isCatchall: false,
    reason: 'ZeroBounce confirmed mailbox does not exist (mailbox_not_found)'
  });

  const res5 = await emailVerificationService.verifyEmail({
    email: 'fakeuser999@gmail.com',
    name: 'Provider Invalid User',
    seenInFileSet,
    existingDbSet
  });
  assert(res5.status === 'Invalid', 'Provider confirmed invalid mailbox marked Invalid', `Got ${res5.status}`);
  assert(res5.mailbox === 'undeliverable', 'Mailbox marked undeliverable', `Got ${res5.mailbox}`);
  assert(res5.canImport === false, 'Cannot import provider invalid mailbox', `canImport: ${res5.canImport}`);

  // ----------------------------------------------------
  // Scenario 6: Confirmed Valid Mailbox (Provider Delivers)
  // ----------------------------------------------------
  console.log('\n--- Scenario 6: Confirmed Valid Mailbox via Provider ---');
  emailVerificationService.checkExternalProvider = async (email) => ({
    configured: true,
    providerName: 'ZeroBounce',
    deliverability: 'DELIVERABLE',
    mailbox: 'deliverable',
    isCatchall: false,
    reason: 'ZeroBounce confirmed mailbox exists and is deliverable'
  });

  const res6 = await emailVerificationService.verifyEmail({
    email: 'realuser@gmail.com',
    name: 'Valid Real User',
    seenInFileSet,
    existingDbSet
  });
  assert(res6.status === 'Valid', 'Provider confirmed deliverable marked Valid', `Got ${res6.status}`);
  assert(res6.mailbox === 'deliverable', 'Mailbox marked deliverable', `Got ${res6.mailbox}`);
  assert(res6.canImport === true, 'Can import confirmed Valid', `canImport: ${res6.canImport}`);

  // ----------------------------------------------------
  // Scenario 7: Catch-All Domain Detection
  // ----------------------------------------------------
  console.log('\n--- Scenario 7: Catch-All Domain Detection ---');
  emailVerificationService.checkExternalProvider = async (email) => ({
    configured: true,
    providerName: 'NeverBounce',
    deliverability: 'CATCH_ALL',
    mailbox: 'catch-all',
    isCatchall: true,
    reason: 'Catch-all domain: Server accepts all addresses'
  });

  const res7 = await emailVerificationService.verifyEmail({
    email: 'catchall-test@google.com',
    name: 'Catchall User',
    seenInFileSet,
    existingDbSet
  });
  assert(res7.status === 'Catch-All', 'Catch-all domain marked CATCH-ALL (NEVER VALID!)', `Got ${res7.status}`);
  assert(res7.status !== 'Valid', 'Must NOT be marked Valid', `Got ${res7.status}`);
  assert(res7.mailbox === 'catch-all', 'Mailbox marked catch-all', `Got ${res7.mailbox}`);
  assert(res7.canImport === false, 'Catch-All cannot be imported by default', `canImport: ${res7.canImport}`);

  // ----------------------------------------------------
  // Scenario 8: Verification API Timeout
  // ----------------------------------------------------
  console.log('\n--- Scenario 8: Verification API Timeout ---');
  emailVerificationService.checkExternalProvider = async (email) => ({
    configured: true,
    providerName: 'Bouncer',
    deliverability: 'UNKNOWN',
    mailbox: 'unknown',
    error: 'timeout',
    reason: 'Bouncer verification request timed out'
  });

  const res8 = await emailVerificationService.verifyEmail({
    email: 'client@microsoft.com',
    name: 'Timeout User',
    seenInFileSet,
    existingDbSet
  });
  assert(res8.status === 'Unknown', 'API Timeout marked UNKNOWN (NEVER VALID!)', `Got ${res8.status}`);
  assert(res8.status !== 'Valid', 'Timeout must NOT fall back to Valid', `Got ${res8.status}`);
  assert(res8.mailbox === 'unknown', 'Mailbox marked unknown', `Got ${res8.mailbox}`);
  assert(res8.canImport === false, 'Cannot import unknown', `canImport: ${res8.canImport}`);

  // ----------------------------------------------------
  // Scenario 9: Verification API Auth Failure
  // ----------------------------------------------------
  console.log('\n--- Scenario 9: Verification API Auth Failure ---');
  emailVerificationService.checkExternalProvider = async (email) => ({
    configured: true,
    providerName: 'ZeroBounce',
    deliverability: 'UNKNOWN',
    mailbox: 'unknown',
    error: 'auth_failed',
    reason: 'ZeroBounce authentication failed (invalid API key)'
  });

  const res9 = await emailVerificationService.verifyEmail({
    email: 'lead@enterprise.com',
    name: 'Auth Failure User',
    seenInFileSet,
    existingDbSet
  });
  assert(res9.status === 'Unknown', 'API Auth Failure marked UNKNOWN (NEVER VALID!)', `Got ${res9.status}`);
  assert(res9.status !== 'Valid', 'Auth failure must NOT fall back to Valid', `Got ${res9.status}`);
  assert(res9.mailbox === 'unknown', 'Mailbox marked unknown', `Got ${res9.mailbox}`);
  assert(res9.canImport === false, 'Cannot import unknown', `canImport: ${res9.canImport}`);

  // ----------------------------------------------------
  // Scenario 10: Role-Based Email Address
  // ----------------------------------------------------
  console.log('\n--- Scenario 10: Role-Based Address Detection ---');
  emailVerificationService.checkExternalProvider = originalCheckExternal;
  if (originalApiKey) process.env.EMAIL_VERIFY_API_KEY = originalApiKey;

  const res10 = await emailVerificationService.verifyEmail({
    email: 'support@gmail.com',
    name: 'Support Team',
    seenInFileSet,
    existingDbSet
  });
  assert(res10.status === 'Role-Based', 'support@ marked Role-Based', `Got ${res10.status}`);
  assert(res10.isRoleBased === true, 'isRoleBased flag is true', `isRoleBased: ${res10.isRoleBased}`);
  assert(res10.canImport === false, 'Role-based requires explicit approval', `canImport: ${res10.canImport}`);

  // ----------------------------------------------------
  // Scenario 11: In-File Duplicate Detection
  // ----------------------------------------------------
  console.log('\n--- Scenario 11: In-File Duplicate Detection ---');
  const res11 = await emailVerificationService.verifyEmail({
    email: 'realuser@gmail.com', // Already seen in Scenario 6
    name: 'Duplicate Real User',
    seenInFileSet,
    existingDbSet
  });
  assert(res11.status === 'Duplicate', 'Second appearance in file marked Duplicate', `Got ${res11.status}`);
  assert(res11.canImport === false, 'Duplicate cannot be imported', `canImport: ${res11.canImport}`);

  // ----------------------------------------------------
  // Scenario 12: In-Database Duplicate Detection
  // ----------------------------------------------------
  console.log('\n--- Scenario 12: In-Database Duplicate Detection ---');
  const res12 = await emailVerificationService.verifyEmail({
    email: 'existing.user@company.com', // In existingDbSet
    name: 'Database Duplicate',
    seenInFileSet,
    existingDbSet
  });
  assert(res12.status === 'Duplicate', 'Already in database marked Duplicate', `Got ${res12.status}`);
  assert(res12.canImport === false, 'Duplicate cannot be imported', `canImport: ${res12.canImport}`);

  // ----------------------------------------------------
  // Scenario 13: Null MX Domain (RFC 7505)
  // ----------------------------------------------------
  console.log('\n--- Scenario 13: Null MX Domain Handling ---');
  const originalCheckMx = emailVerificationService.checkDomainAndMx;
  emailVerificationService.checkDomainAndMx = async () => ({
    domainExists: true,
    mxFound: false,
    isNullMx: true,
    domainStatus: 'valid',
    mxStatus: 'null_mx',
    mxHost: null,
    reason: 'Domain explicitly rejects incoming emails (Null MX configured)'
  });

  const res13 = await emailVerificationService.verifyEmail({
    email: 'user@nullmxdomain.org',
    name: 'Null MX User',
    seenInFileSet,
    existingDbSet
  });
  assert(res13.status === 'Invalid', 'Null MX marked Invalid', `Got ${res13.status}`);
  assert(res13.mx === 'null_mx', 'MX status is null_mx', `Got ${res13.mx}`);
  assert(res13.canImport === false, 'Cannot import Null MX', `canImport: ${res13.canImport}`);
  emailVerificationService.checkDomainAndMx = originalCheckMx;

  // ----------------------------------------------------
  // Scenario 14: Batch Verification & Report Generation
  // ----------------------------------------------------
  console.log('\n--- Scenario 14: Batch Verification Summary & Report ---');
  const batchRes = await emailVerificationService.verifyBatch({
    rawContacts: [
      { email: 'bad-syntax' },
      { email: 'user@nonexistent999xyz888.com' },
      { email: 'info@gmail.com' },
      { email: 'anon@mailinator.com' },
      { email: 'contact123@gmail.com' }
    ],
    userId: null
  });

  assert(batchRes.results.length === 5, 'Batch processed all 5 contacts', `Got ${batchRes.results.length}`);
  assert(batchRes.summary.total === 5, 'Total summary matches', `Got ${batchRes.summary.total}`);
  assert(typeof batchRes.summary.catchAll === 'number', 'Summary includes catchAll count', `catchAll: ${batchRes.summary.catchAll}`);
  assert(typeof batchRes.summary.unknown === 'number', 'Summary includes unknown count', `unknown: ${batchRes.summary.unknown}`);

  // Report generation test
  const xlsxReport = emailVerificationService.generateReport({
    results: batchRes.results,
    format: 'xlsx'
  });
  assert(xlsxReport.buffer instanceof Buffer && xlsxReport.buffer.length > 0, 'Excel report generated buffer');
  assert(xlsxReport.contentType.includes('spreadsheetml'), 'Excel content type is valid');

  const csvReport = emailVerificationService.generateReport({
    results: batchRes.results,
    format: 'csv'
  });
  assert(csvReport.buffer instanceof Buffer && csvReport.buffer.length > 0, 'CSV report generated buffer');
  const csvContent = csvReport.buffer.toString('utf-8');
  assert(csvContent.includes('Syntax') && csvContent.includes('Domain') && csvContent.includes('MX Records') && csvContent.includes('Mailbox Verification'), 'CSV includes all required multi-level audit columns');

  console.log('\n====================================================');
  console.log(`🏁 TEST SUITE COMPLETED: ${passCount} PASSED, ${failCount} FAILED`);
  console.log('====================================================');

  if (failCount > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Unhandled test error:', err);
  process.exit(1);
});
