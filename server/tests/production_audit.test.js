import 'dotenv/config';
import test, { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import mongoose from 'mongoose';

import { encryptSecret, decryptSecret, isEncryptedSecret, generateSecureToken } from '../utils/crypto.js';
import {
  isValidEmail,
  isValidObjectId,
  escapeRegex,
  clampPagination,
  hasCRLF,
  isSafeHttpUrl,
  sanitizeSpreadsheetCell
} from '../utils/validators.js';
import { escapeHtml, sanitizeEmailHtml } from '../utils/sanitizeHtml.js';
import { personalizeContent, personalizeSubject } from '../utils/personalize.js';
import { emailVerificationService } from '../services/emailVerificationService.js';
import { domainHealthService } from '../services/domainHealthService.js';
import { classifySmtpError, checkAccountQuota, recordProviderError, recordProviderSuccess, emailService } from '../services/emailService.js';
import { classifyInboundMessage } from '../services/replyMonitorService.js';
import { closeQueueConnections, dispatchCampaign, processSingleEmail } from '../jobs/emailQueue.js';

import { connectDB } from '../config/db.js';
import authRoutes from '../routes/authRoutes.js';
import contactRoutes from '../routes/contactRoutes.js';
import campaignRoutes from '../routes/campaignRoutes.js';
import templateRoutes from '../routes/templateRoutes.js';
import analyticsRoutes from '../routes/analyticsRoutes.js';
import replyRoutes from '../routes/replyRoutes.js';
import verificationRoutes from '../routes/verificationRoutes.js';
import notificationRoutes from '../routes/notificationRoutes.js';
import trackingRoutes from '../routes/trackingRoutes.js';

import User from '../models/User.js';
import Contact from '../models/Contact.js';
import ContactGroup from '../models/ContactGroup.js';
import Campaign from '../models/Campaign.js';
import EmailLog from '../models/EmailLog.js';
import EmailTemplate from '../models/EmailTemplate.js';
import ImportBatch from '../models/ImportBatch.js';
import SuppressionEntry from '../models/SuppressionEntry.js';
import Notification from '../models/Notification.js';

describe('MailFlow Security & Utility Unit Tests', () => {
  it('encrypts and decrypts secrets using AES-256-GCM while remaining backward compatible', () => {
    const plain = 'smtp_super_secret_app_pass_123!';
    const encrypted = encryptSecret(plain);
    assert.ok(isEncryptedSecret(encrypted), 'Expected enc:v1: ciphertext prefix');
    assert.notEqual(encrypted, plain);
    assert.equal(decryptSecret(encrypted), plain);
    assert.equal(decryptSecret('legacy_plaintext_secret'), 'legacy_plaintext_secret');
    assert.equal(encryptSecret(''), '');
    assert.equal(decryptSecret(''), '');
  });

  it('sanitizes dangerous HTML tags and attributes without stripping safe styling', () => {
    const dirty = '<p style="color:navy" onclick="alert(1)">Hello</p><script>evil()</script><a href="javascript:alert(2)">Bad</a><a href="https://example.com">Good</a><iframe src="https://evil.test"></iframe>';
    const clean = sanitizeEmailHtml(dirty);
    assert.ok(!/<script/i.test(clean));
    assert.ok(!/<iframe/i.test(clean));
    assert.ok(!/onclick=/i.test(clean));
    assert.ok(!/javascript:/i.test(clean));
    assert.ok(clean.includes('https://example.com'));
    assert.ok(clean.includes('Hello'));
  });

  it('escapes HTML variables in personalizeContent and preserves plain-text angle-bracket emails', () => {
    const xssBody = '<p>Hi {{firstName}}, welcome to {{companyName}}! Key: {{constructor}}</p>';
    const rendered = personalizeContent({
      template: xssBody,
      contact: {
        _id: 'c123',
        firstName: '<img src=x onerror=alert(1)>',
        company: 'Acme & Co <script>x</script>',
        email: 'lead@example.com',
        unsubscribeToken: 'unsub_tok'
      },
      campaign: { _id: 'camp123', senderName: 'MailFlow', userId: 'user1' },
      logId: 'log123',
      trackingToken: 'tok_abc'
    });
    assert.ok(!rendered.includes('<img src=x onerror=alert(1)>'));
    assert.ok(rendered.includes('&lt;img src=x'));
    assert.ok(!rendered.includes('<script>'));
    assert.ok(!rendered.includes('onerror=alert(1)'));
    assert.ok(rendered.includes('/api/track/open/log123.png?t=tok_abc'));
    assert.ok(rendered.includes('/api/unsubscribe/c123/camp123?token=unsub_tok'));

    // Plain text email note with <email@domain.com> should stay escaped & not turn into raw HTML tag injection
    const plain = personalizeContent({
      template: 'Contact <support@example.com> for details',
      contact: { firstName: 'Sam', email: 'sam@example.com' }
    });
    assert.ok(plain.includes('&lt;support@example.com&gt;'), 'Angle-bracket email in plain text must be HTML-escaped safely');
  });

  it('blocks formula injection, unsafe URLs, CRLF header injection, and regex DoS', () => {
    assert.equal(sanitizeSpreadsheetCell('=CMD("calc")'), "'=CMD(\"calc\")");
    assert.equal(sanitizeSpreadsheetCell('+1234'), "'+1234");
    assert.equal(sanitizeSpreadsheetCell('-5678'), "'-5678");
    assert.equal(sanitizeSpreadsheetCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
    assert.equal(sanitizeSpreadsheetCell('normal@example.com'), 'normal@example.com');

    assert.equal(isSafeHttpUrl('https://mailflow.app/offer?a=1'), true);
    assert.equal(isSafeHttpUrl('http://example.com'), true);
    assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
    assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);

    assert.equal(hasCRLF('Subject Line'), false);
    assert.equal(hasCRLF('Subject\r\nBcc: attacker@evil.com'), true);
    assert.equal(escapeRegex('a.*+?^${}()|[]\\b'), 'a\\.\\*\\+\\?\\^\\$\\{\\}\\(\\)\\|\\[\\]\\\\b');
    assert.deepEqual(clampPagination('0', '9999', 200), { page: 1, limit: 200, skip: 0 });
  });
});

describe('Email Verification, Domain Health, Quota & Reply Classifiers', () => {
  it('enforces multi-level verification rules and populates verification metadata', async () => {
    const origCheckDns = emailVerificationService.checkDomainAndMx;
    const origCheckExt = emailVerificationService.checkExternalProvider;
    const origCheckSmtp = emailVerificationService.checkMailboxSmtp;

    try {
      const seenInFileSet = new Set();
      const existingDbSet = new Set(['already@saved.com']);

      // 1. Invalid syntax -> Invalid
      const rInvalid = await emailVerificationService.verifyEmail({ email: 'not..valid@@x', seenInFileSet, existingDbSet });
      assert.equal(rInvalid.status, 'Invalid');
      assert.equal(rInvalid.canImport, false);
      assert.ok(!Number.isNaN(Date.parse(rInvalid.verificationDate)));
      assert.ok(!Number.isNaN(Date.parse(rInvalid.nextReverificationDate)));
      assert.equal(typeof rInvalid.verificationConfidence, 'number');

      // 2. Disposable -> Risky
      const rDisp = await emailVerificationService.verifyEmail({ email: 'throwaway@mailinator.com', seenInFileSet, existingDbSet });
      assert.equal(rDisp.status, 'Risky');
      assert.equal(rDisp.isDisposable, true);
      assert.equal(rDisp.canImport, false);

      // 3. In-database duplicate -> Duplicate (without external checks)
      const rDbDup = await emailVerificationService.verifyEmail({ email: 'already@saved.com', seenInFileSet, existingDbSet });
      assert.equal(rDbDup.status, 'Duplicate');
      assert.equal(rDbDup.isDuplicate, true);
      assert.equal(rDbDup.canImport, false);

      // Mock DNS for controlled behavioral checks
      emailVerificationService.checkDomainAndMx = async () => ({
        domainExists: true,
        mxFound: true,
        isNullMx: false,
        domainStatus: 'valid',
        mxStatus: 'valid',
        mxHost: 'mx.example.com'
      });

      // 4. Role-based + deliverable -> Role-Based (not auto-Invalid)
      emailVerificationService.checkExternalProvider = async () => ({
        configured: true,
        providerName: 'MockVerifier',
        deliverability: 'DELIVERABLE',
        mailbox: 'deliverable',
        isCatchall: false
      });
      const rRole = await emailVerificationService.verifyEmail({ email: 'info@company.test', seenInFileSet, existingDbSet });
      assert.equal(rRole.status, 'Role-Based');
      assert.equal(rRole.isRoleBased, true);
      assert.equal(rRole.verificationProvider, 'MockVerifier');

      // 5. In-file duplicate -> Duplicate
      const rFileDup = await emailVerificationService.verifyEmail({ email: 'INFO@company.test', seenInFileSet, existingDbSet });
      assert.equal(rFileDup.status, 'Duplicate');

      // 6. SMTP blocked / timeout -> Unknown (NEVER Valid)
      emailVerificationService.checkExternalProvider = async () => ({ configured: false });
      emailVerificationService.checkMailboxSmtp = async () => ({
        mailbox: 'unknown',
        deliverability: 'UNKNOWN',
        status: 'Unknown',
        reason: 'Port 25 blocked'
      });
      const rUnknown = await emailVerificationService.verifyEmail({ email: 'realperson@company.test', seenInFileSet, existingDbSet });
      assert.equal(rUnknown.status, 'Unknown');
      assert.equal(rUnknown.canImport, false);

      // 7. Catch-all -> Catch-All (NEVER Valid)
      emailVerificationService.checkMailboxSmtp = async () => ({
        mailbox: 'catch-all',
        deliverability: 'CATCH_ALL',
        isCatchall: true,
        status: 'Catch-All',
        reason: 'Catch-all accepted probe'
      });
      const rCatch = await emailVerificationService.verifyEmail({ email: 'someone@catchall.test', seenInFileSet, existingDbSet });
      assert.equal(rCatch.status, 'Catch-All');
      assert.equal(rCatch.canImport, false);

      // 8. Null MX -> Invalid
      emailVerificationService.checkDomainAndMx = async () => ({
        domainExists: true,
        mxFound: false,
        isNullMx: true,
        domainStatus: 'valid',
        mxStatus: 'null_mx',
        mxHost: null
      });
      const rNullMx = await emailVerificationService.verifyEmail({ email: 'nobody@nullmx.test', seenInFileSet, existingDbSet });
      assert.equal(rNullMx.status, 'Invalid');
      assert.equal(rNullMx.mx, 'null_mx');
    } finally {
      emailVerificationService.checkDomainAndMx = origCheckDns;
      emailVerificationService.checkExternalProvider = origCheckExt;
      emailVerificationService.checkMailboxSmtp = origCheckSmtp;
    }
  });

  it('classifies SMTP errors and enforces per-account quotas + circuit breaker', () => {
    const hard550 = classifySmtpError({ responseCode: 550, response: '550 5.1.1 The email account does not exist' });
    assert.equal(hard550.classification, 'permanent');
    assert.equal(hard550.retryable, false);
    assert.equal(hard550.isRecipientBlocked, true);

    const rate421 = classifySmtpError({ responseCode: 421, response: '421 4.7.0 Too many messages sent, try again later' });
    assert.equal(rate421.classification, 'transient');
    assert.equal(rate421.retryable, true);

    const gmailDaily550 = classifySmtpError({
      responseCode: 550,
      response: 'Data command failed: 550-5.4.5 Daily user sending limit exceeded.'
    });
    assert.equal(gmailDaily550.isSenderLimit, true);
    assert.equal(gmailDaily550.isRecipientBlocked, false);
    assert.equal(gmailDaily550.retryable, false);

    const acctKey = `test_quota_${Date.now()}`;
    const q1 = checkAccountQuota(acctKey, { provider: 'gmail', perMinuteLimit: 1 });
    assert.equal(q1.allowed, true);
    recordProviderSuccess(acctKey);
    for (let i = 0; i < 5; i++) recordProviderError(acctKey, '535 Authentication failed');
    const q2 = checkAccountQuota(acctKey, { provider: 'gmail' });
    assert.equal(q2.allowed, false);
    assert.match(q2.reason, /Circuit breaker/i);
  });

  it('classifies inbound replies into Out of Office, Bounce, Unsubscribe Request, and Interested', () => {
    const ooo = classifyInboundMessage({
      subject: 'Out of Office Re: Partnership',
      text: 'I am currently out of office with limited email access until Monday.',
      headers: new Map([['auto-submitted', 'auto-replied']])
    });
    assert.equal(ooo.classification, 'Out of Office');
    assert.equal(ooo.isAutoReply, true);

    const dsn = classifyInboundMessage({
      subject: 'Mail delivery failed: returning message to sender',
      from: { value: [{ address: 'mailer-daemon@googlemail.com' }] },
      text: '550 5.1.1 Recipient address rejected: User unknown'
    });
    assert.equal(dsn.classification, 'Bounce');
    assert.equal(dsn.isBounce, true);

    const unsub = classifyInboundMessage({
      subject: 'Re: Video Editing Services',
      text: 'Please unsubscribe me and stop emailing this address.'
    });
    assert.equal(unsub.classification, 'Unsubscribe Request');
    assert.equal(unsub.isUnsubscribeRequest, true);

    const human = classifyInboundMessage({
      subject: 'Re: Real Estate Lead',
      text: 'Interested! Please schedule a call with us tomorrow afternoon.'
    });
    assert.equal(human.classification, 'Interested');
    assert.equal(human.isAutoReply, false);
  });

  it('handles domainHealthService validation cleanly', async () => {
    const bad = await domainHealthService.checkDomainHealth('invalid');
    assert.ok(bad.error);
    assert.equal(bad.overallScore, 0);
    const live = await domainHealthService.checkDomainHealth('gmail.com');
    assert.equal(live.domain, 'gmail.com');
    assert.ok(Array.isArray(live.recommendations));
  });

  it('routes Brevo REST API keys cleanly (explicit key and xkeysib- pasted in SMTP pass)', async () => {
    const origFetch = global.fetch;
    const calls = [];
    global.fetch = async (url, opts) => {
      calls.push({ url, opts, body: opts?.body ? JSON.parse(opts.body) : null });
      return {
        ok: true,
        status: 201,
        json: async () => ({ messageId: '<brevo-test-123@brevo.api>' })
      };
    };

    try {
      const res = await emailService.sendEmail({
        from: '"MailFlow Sender" <sender@company.test>',
        to: 'lead@client.test',
        subject: 'Hello World',
        html: '<p>Test email</p>',
        unsubscribeUrl: 'https://app.test/api/unsubscribe/1/2?token=abc',
        smtpSettings: {
          host: 'smtp-relay.brevo.com',
          port: 587,
          user: 'sender@company.test',
          pass: 'xkeysib-test-api-key-999',
          fromEmail: 'sender@company.test'
        }
      });

      assert.equal(res.provider, 'Brevo API');
      assert.equal(res.messageId, '<brevo-test-123@brevo.api>');
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
      assert.equal(calls[0].opts.headers['api-key'], 'xkeysib-test-api-key-999');
      assert.equal(calls[0].body.sender.email, 'sender@company.test');
      assert.equal(calls[0].body.to[0].email, 'lead@client.test');
      assert.equal(calls[0].body.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
    } finally {
      global.fetch = origFetch;
    }
  });
});

describe('End-to-End HTTP API Security, IDOR, Tracking & Suppression Integration', () => {
  let server;
  let baseUrl = '';
  let dbReady = false;
  const runId = Date.now();
  const userA = { name: 'Audit User A', email: `audit_a_${runId}@mailflow.test`, password: 'StrongPassword123!' };
  const userB = { name: 'Audit User B', email: `audit_b_${runId}@mailflow.test`, password: 'StrongPassword456!' };
  let tokenA = '';
  let tokenB = '';
  let idA = '';
  let idB = '';
  let createdCampaignId = '';
  let createdTemplateId = '';
  let createdGroupId = '';
  let createdContactId = '';
  let createdLogId = '';
  let createdNotifId = '';

  const reqJson = async (method, urlPath, body, token, extraHeaders = {}) => {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...extraHeaders
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: 'manual'
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { status: res.status, headers: res.headers, text, json };
  };

  before(async () => {
    try {
      await connectDB();
      dbReady = mongoose.connection.readyState === 1;
    } catch (_) {
      dbReady = false;
    }
    if (!dbReady) return;

    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);
    app.use('/api/contacts', contactRoutes);
    app.use('/api/campaigns', campaignRoutes);
    app.use('/api/templates', templateRoutes);
    app.use('/api/analytics', analyticsRoutes);
    app.use('/api/replies', replyRoutes);
    app.use('/api/verify', verificationRoutes);
    app.use('/api/notifications', notificationRoutes);
    app.use('/api', trackingRoutes);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    try {
      if (dbReady) {
        const staleAuditUsers = await User.find({ email: /^audit_[ab]_\d+@mailflow\.test$/i }).select('_id').lean();
        const userIds = Array.from(new Set([
          ...[idA, idB].filter(Boolean).map(String),
          ...staleAuditUsers.map((u) => String(u._id))
        ]));
        if (userIds.length > 0) {
          await Promise.all([
            EmailLog.deleteMany({ userId: { $in: userIds } }),
            Campaign.deleteMany({ userId: { $in: userIds } }),
            Contact.deleteMany({ userId: { $in: userIds } }),
            ContactGroup.deleteMany({ userId: { $in: userIds } }),
            EmailTemplate.deleteMany({ userId: { $in: userIds } }),
            ImportBatch.deleteMany({ userId: { $in: userIds } }),
            SuppressionEntry.deleteMany({ userId: { $in: userIds } }),
            Notification.deleteMany({ userId: { $in: userIds } }),
            User.deleteMany({ _id: { $in: userIds } })
          ]);
        }
        if (server) {
          if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
          await new Promise((resolve) => server.close(resolve));
        }
        await mongoose.connection.close().catch(() => {});
      }
    } finally {
      emailService.closeAllPools();
      await closeQueueConnections();
    }
  });

  it('registers users safely, rejects weak passwords, encrypts secrets & never leaks them', async (t) => {
    if (!dbReady) return t.skip('MongoDB unavailable in current environment');

    const weakRes = await reqJson('POST', '/api/auth/register', {
      name: 'Weak User',
      email: `weak_${runId}@mailflow.test`,
      password: '123'
    });
    assert.equal(weakRes.status, 400);

    const regA = await reqJson('POST', '/api/auth/register', userA);
    assert.equal(regA.status, 201);
    assert.ok(regA.json.token);
    assert.equal(regA.json.user.password, undefined);
    assert.equal(regA.json.user.brevoApiKey, undefined);
    tokenA = regA.json.token;
    idA = regA.json.user.id || regA.json.user._id;

    const regB = await reqJson('POST', '/api/auth/register', userB);
    assert.equal(regB.status, 201);
    tokenB = regB.json.token;
    idB = regB.json.user.id || regB.json.user._id;

    // Update profile with sensitive SMTP/Brevo secrets
    const profRes = await reqJson('PUT', '/api/auth/profile', {
      smtpSettings: {
        provider: 'gmail',
        host: 'smtp.gmail.com',
        port: 587,
        user: 'sender@gmail.com',
        pass: 'super_secret_smtp_pass'
      },
      brevoApiKey: 'xkeysib-secret-12345'
    }, tokenA);
    assert.equal(profRes.status, 200);
    assert.equal(profRes.json.user.smtpSettings.pass, undefined, 'API response must never leak smtpSettings.pass');
    assert.equal(profRes.json.user.smtpSettings.hasPass, true);
    assert.equal(profRes.json.user.hasBrevoApiKey, true);

    // Verify encrypted at rest in MongoDB
    const rawUser = await User.findById(idA).select('+smtpSettings.pass +brevoApiKey').lean();
    assert.ok(isEncryptedSecret(rawUser.smtpSettings.pass));
    assert.ok(isEncryptedSecret(rawUser.brevoApiKey));

    // Updating unrelated field without pass preserves stored secret
    const prof2Res = await reqJson('PUT', '/api/auth/profile', { company: 'Updated Corp', smtpSettings: { user: 'sender@gmail.com', pass: '' } }, tokenA);
    assert.equal(prof2Res.status, 200);
    assert.equal(prof2Res.json.user.smtpSettings.hasPass, true);
  });

  it('enforces category isolation, groups, and bulk creation + prevents cross-user IDOR', async (t) => {
    if (!dbReady) return t.skip('MongoDB unavailable in current environment');

    const gRes = await reqJson('POST', '/api/contacts/groups', { name: 'RE VIPs', category: 'Real Estate' }, tokenA);
    assert.equal(gRes.status, 201);
    createdGroupId = gRes.json.group._id;

    const c1 = await reqJson('POST', '/api/contacts', {
      name: 'Alice Agent',
      email: `alice_${runId}@realestate.test`,
      category: 'Real Estate',
      group: 'RE VIPs',
      verificationStatus: 'Valid'
    }, tokenA);
    assert.equal(c1.status, 201);
    createdContactId = c1.json._id || c1.json.contact?._id;

    await reqJson('POST', '/api/contacts', {
      name: 'Bob Editor',
      email: `bob_${runId}@video.test`,
      category: 'Video Editing',
      verificationStatus: 'Valid'
    }, tokenA);

    const reOnly = await reqJson('GET', '/api/contacts?category=Real%20Estate', undefined, tokenA);
    assert.equal(reOnly.status, 200);
    assert.equal(reOnly.json.contacts.length, 1);
    assert.equal(reOnly.json.contacts[0].email, `alice_${runId}@realestate.test`);

    const tmplRes = await reqJson('POST', '/api/templates', {
      name: 'Audit Template',
      subject: 'Hello {{firstName}}',
      html: '<p>Hi {{firstName}}</p>'
    }, tokenA);
    assert.equal(tmplRes.status, 201);
    createdTemplateId = tmplRes.json._id || tmplRes.json.template?._id;

    // Campaign creation prevents mass-assignment of status/userId
    const campRes = await reqJson('POST', '/api/campaigns', {
      name: 'Audit Campaign',
      senderName: 'User A',
      senderEmail: userA.email,
      subject: 'Quick note',
      body: '<p>Hi there</p>',
      status: 'completed',
      userId: idB
    }, tokenA);
    assert.equal(campRes.status, 201);
    const createdCamp = campRes.json.campaign || campRes.json;
    assert.equal(createdCamp.status, 'draft');
    assert.equal(String(createdCamp.userId), String(idA));
    createdCampaignId = createdCamp._id;

    // Seed EmailLog + Notification belonging to User A
    const logDoc = await EmailLog.create({
      userId: idA,
      campaignId: createdCampaignId,
      contactId: createdContactId,
      recipientEmail: `alice_${runId}@realestate.test`,
      recipientName: 'Alice Agent',
      status: 'delivered',
      trackingToken: generateSecureToken(16),
      nextFollowUpDate: new Date(Date.now() + 86400000)
    });
    createdLogId = String(logDoc._id);

    const notifDoc = await Notification.create({
      userId: idA,
      title: 'Private Alert',
      message: 'User A notification',
      type: 'system',
      severity: 'info'
    });
    createdNotifId = String(notifDoc._id);

    // Cross-user IDOR checks by User B -> all must be denied (403/404)
    assert.equal((await reqJson('GET', `/api/campaigns/${createdCampaignId}`, undefined, tokenB)).status, 404);
    assert.equal((await reqJson('DELETE', `/api/campaigns/${createdCampaignId}`, undefined, tokenB)).status, 404);
    assert.equal((await reqJson('GET', `/api/templates/${createdTemplateId}`, undefined, tokenB)).status, 404);
    assert.equal((await reqJson('GET', `/api/analytics/campaign/${createdCampaignId}/recipients`, undefined, tokenB)).status, 404);
    assert.equal((await reqJson('GET', `/api/replies/conversation/${createdLogId}`, undefined, tokenB)).status, 404);
    assert.equal((await reqJson('POST', `/api/replies/cancel-followup/${createdLogId}`, {}, tokenB)).status, 404);
    assert.equal((await reqJson('PUT', `/api/notifications/${createdNotifId}/read`, {}, tokenB)).status, 404);
    const sseAbort = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/notifications/stream`, {
      headers: { Authorization: `Bearer ${tokenB}` },
      signal: sseAbort.signal
    });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/i);
    sseAbort.abort();
    const unauthStream = await fetch(`${baseUrl}/api/notifications/stream`);
    assert.equal(unauthStream.status, 401);
  });

  it('tracks opens/clicks safely, blocks open redirects, flags bots, and enforces RFC 8058 scanner-safe unsubscribe', async (t) => {
    if (!dbReady) return t.skip('MongoDB unavailable in current environment');

    const logDoc = await EmailLog.findById(createdLogId).lean();
    const contactDoc = await Contact.findById(createdContactId).lean();

    // 1. Wrong tracking token -> does not mark opened
    await reqJson('GET', `/api/track/open/${createdLogId}?t=wrong_token`);
    let updatedLog = await EmailLog.findById(createdLogId).lean();
    assert.equal(updatedLog.openCount || 0, 0);

    // 2. Valid open with security scanner UA -> records bot suspicion
    await reqJson('GET', `/api/track/open/${createdLogId}?t=${logDoc.trackingToken}`, undefined, undefined, {
      'User-Agent': 'Mozilla/5.0 (compatible; Barracuda-Email-Security-Scanner)'
    });
    updatedLog = await EmailLog.findById(createdLogId).lean();
    assert.equal(updatedLog.status, 'opened');
    assert.equal(updatedLog.openCount, 1);
    assert.equal(updatedLog.isBotSuspected, true);
    assert.equal(updatedLog.trackingSource, 'scanner_bot');

    // Gmail proxy UA -> marks source gmail_image_proxy & overrides bot flag
    await reqJson('GET', `/api/track/open/${createdLogId}?t=${logDoc.trackingToken}`, undefined, undefined, {
      'User-Agent': 'Mozilla/5.0 (compatible; GoogleImageProxy)'
    });
    updatedLog = await EmailLog.findById(createdLogId).lean();
    assert.equal(updatedLog.openCount, 2);
    assert.equal(updatedLog.trackingSource, 'gmail_image_proxy');
    assert.equal(updatedLog.isBotSuspected, false);

    // 3. Unsafe click redirect -> 400
    const badClick = await reqJson('GET', `/api/track/click/${createdLogId}?url=${encodeURIComponent('javascript:alert(1)')}&t=${logDoc.trackingToken}`);
    assert.equal(badClick.status, 400);

    // 4. Safe click redirect -> 302
    const goodClick = await reqJson('GET', `/api/track/click/${createdLogId}?url=${encodeURIComponent('https://example.com/listing')}&t=${logDoc.trackingToken}`);
    assert.equal(goodClick.status, 302);
    assert.equal(goodClick.headers.get('location'), 'https://example.com/listing');

    // 5. GET unsubscribe renders confirmation page WITHOUT mutating contact (scanner safe!)
    const unsubGet = await reqJson('GET', `/api/unsubscribe/${createdContactId}/${createdCampaignId}?token=${contactDoc.unsubscribeToken}`);
    assert.equal(unsubGet.status, 200);
    assert.ok(unsubGet.text.includes('Confirm Unsubscribe'));
    let cCheck = await Contact.findById(createdContactId).lean();
    assert.equal(cCheck.isUnsubscribed, false);

    // 6. POST RFC 8058 one-click unsubscribe mutates contact + inserts SuppressionEntry + clears follow-up
    const unsubPost = await reqJson('POST', `/api/unsubscribe/${createdContactId}/${createdCampaignId}?token=${contactDoc.unsubscribeToken}`);
    assert.equal(unsubPost.status, 200);
    cCheck = await Contact.findById(createdContactId).lean();
    assert.equal(cCheck.isUnsubscribed, true);
    const supp = await SuppressionEntry.findOne({ userId: idA, email: cCheck.email }).lean();
    assert.ok(supp);
    const postUnsubLog = await EmailLog.findById(createdLogId).lean();
    assert.equal(postUnsubLog.nextFollowUpDate, null);
  });

  it('dispatches campaign, enforces suppression, passes decrypted Brevo/SMTP credentials & updates counters', async (t) => {
    if (!dbReady) return t.skip('MongoDB unavailable in current environment');

    // Note: alice_${runId}@realestate.test was unsubscribed in previous test, so only bob_${runId}@video.test is eligible
    const camp2Res = await reqJson('POST', '/api/campaigns', {
      name: 'Full Pipeline Dispatch Test',
      senderName: 'User A',
      senderEmail: userA.email,
      subject: 'Project for {{firstName}}',
      body: '<p>Hi {{firstName}}, lets collaborate!</p>'
    }, tokenA);
    assert.equal(camp2Res.status, 201);
    const camp2Id = (camp2Res.json.campaign || camp2Res.json)._id;

    const origSendEmail = emailService.sendEmail;
    const dispatchedCalls = [];
    emailService.sendEmail = async (payload) => {
      dispatchedCalls.push(payload);
      return {
        messageId: `<mock-sent-${Date.now()}@mailflow.test>`,
        accepted: [payload.to],
        rejected: [],
        provider: 'MockSMTP'
      };
    };

    try {
      const dispatchRes = await dispatchCampaign(camp2Id);
      assert.equal(dispatchRes.dispatched, 1, 'Unsubscribed contact must be excluded; 1 eligible contact queued');

      // Wait briefly for in-memory or Redis queue worker to process the 1 job (dev fallback runs via setImmediate)
      for (let i = 0; i < 30; i++) {
        const checkCamp = await Campaign.findById(camp2Id).lean();
        if (checkCamp?.status === 'completed') break;
        await new Promise((r) => setTimeout(r, 150));
      }

      // If Redis worker isn't running or quota blocked Redis, directly exercise processSingleEmail as fallback check
      const bobLog = await EmailLog.findOne({ campaignId: camp2Id }).lean();
      assert.ok(bobLog, 'EmailLog created for eligible contact');
      if (bobLog.status === 'queued') {
        await processSingleEmail(camp2Id, bobLog.contactId.toString(), bobLog._id.toString());
      }

      assert.equal(dispatchedCalls.length, 1);
      assert.equal(dispatchedCalls[0].to, `bob_${runId}@video.test`);
      assert.equal(dispatchedCalls[0].brevoApiKey, 'xkeysib-secret-12345');
      assert.ok(dispatchedCalls[0].unsubscribeUrl.includes('/api/unsubscribe/'));
      assert.ok(dispatchedCalls[0].html.includes('Hi Bob,'));

      const finalCamp = await Campaign.findById(camp2Id).lean();
      assert.equal(finalCamp.status, 'completed');
      assert.equal(finalCamp.deliveredCount, 1);
      assert.equal(finalCamp.sentCount, 1);

      const finalLog = await EmailLog.findById(bobLog._id).lean();
      assert.equal(finalLog.status, 'delivered');
      assert.equal(finalLog.replyStatus, 'Waiting for Reply');
      assert.ok(finalLog.nextFollowUpDate, '2-day follow-up should be scheduled automatically');

      // Group filter dispatch (case-insensitive 'real' matches contact in 'Real' group + empty group fails cleanly with 400)
      const cGroup = await reqJson('POST', '/api/contacts', {
        firstName: 'Maya',
        email: `maya_${runId}@realgroup.test`,
        category: 'Real Estate',
        group: 'Real'
      }, tokenA);
      assert.equal(cGroup.status, 201);

      const audienceReal = await reqJson('GET', '/api/campaigns/audience-summary?recipientType=group&group=real', undefined, tokenA);
      assert.equal(audienceReal.status, 200);
      assert.equal(audienceReal.json.eligible, 1);

      const emptyGroupCamp = await reqJson('POST', '/api/campaigns', {
        name: 'Empty Group Check',
        senderName: 'User A',
        senderEmail: userA.email,
        subject: 'Group Test',
        body: '<p>Hello</p>',
        recipientType: 'group',
        group: 'nonexistent_empty_group'
      }, tokenA);
      assert.equal(emptyGroupCamp.status, 201);
      const emptyCampId = (emptyGroupCamp.json.campaign || emptyGroupCamp.json)._id;
      await assert.rejects(() => dispatchCampaign(emptyCampId), (err) => err.statusCode === 400);
      const revertedCamp = await Campaign.findById(emptyCampId).lean();
      assert.equal(revertedCamp.status, 'draft');

      // Reactivate bounced/blocked contact endpoint restores eligibility
      await Contact.findByIdAndUpdate(cGroup.json._id, {
        isBounced: true,
        isBlocked: true,
        bounceReason: '550-5.4.5 Daily limit'
      });
      await SuppressionEntry.create({
        email: `maya_${runId}@realgroup.test`,
        scope: 'user',
        userId: idA,
        reason: 'hard_bounce',
        sourceMethod: 'smtp_bounce',
        details: '550-5.4.5 Daily limit'
      });
      const audBefore = await reqJson('GET', '/api/campaigns/audience-summary?recipientType=group&group=real', undefined, tokenA);
      assert.equal(audBefore.json.eligible, 0);

      const reactRes = await reqJson('POST', '/api/contacts/reactivate', { ids: [cGroup.json._id] }, tokenA);
      assert.equal(reactRes.status, 200);
      const audAfter = await reqJson('GET', '/api/campaigns/audience-summary?recipientType=group&group=real', undefined, tokenA);
      assert.equal(audAfter.json.eligible, 1);
    } finally {
      emailService.sendEmail = origSendEmail;
    }
  });
});
