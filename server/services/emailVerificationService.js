import dns from 'dns';
import net from 'net';
import * as XLSX from 'xlsx';
import Contact from '../models/Contact.js';
import EmailLog from '../models/EmailLog.js';
import { sanitizeSpreadsheetCell } from '../utils/validators.js';

const dnsPromises = dns.promises;

// Bounded caches to avoid redundant lookups and unbounded memory growth
const MAX_CACHE_ENTRIES = 5000;
const mailboxCache = new Map();
const catchAllCache = new Map();
const dnsCache = new Map();

const setBoundedCache = (map, key, value) => {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
};

const attachVerificationMetadata = (result, methodOverride = null) => {
  const status = result.status || 'Unknown';
  const now = new Date();
  let confidence = 25;
  let reverificationDays = 7;

  switch (status) {
    case 'Valid':
      confidence = result.mailbox === 'deliverable' ? 95 : 80;
      reverificationDays = 30;
      break;
    case 'Invalid':
      confidence = 95;
      reverificationDays = 90;
      break;
    case 'Risky':
      confidence = 85;
      reverificationDays = 60;
      break;
    case 'Role-Based':
      confidence = result.mailbox === 'deliverable' ? 75 : 50;
      reverificationDays = 14;
      break;
    case 'Catch-All':
      confidence = 45;
      reverificationDays = 14;
      break;
    case 'Duplicate':
      confidence = 100;
      reverificationDays = 30;
      break;
    case 'Unknown':
    default:
      confidence = 25;
      reverificationDays = 3;
      break;
  }

  const nextReverificationDate = new Date(now.getTime() + reverificationDays * 24 * 60 * 60 * 1000);

  return {
    ...result,
    verificationMethod:
      methodOverride ||
      result.verificationMethod ||
      (result.verificationProvider?.includes('SMTP')
        ? 'smtp_rcpt_probe'
        : result.verificationProvider?.includes('Syntax')
        ? 'syntax_check'
        : result.verificationProvider?.includes('DNS')
        ? 'dns_mx_check'
        : 'external_provider_api'),
    verificationDate: now.toISOString(),
    verificationConfidence: confidence,
    verificationReason: result.reason || '',
    nextReverificationDate: nextReverificationDate.toISOString()
  };
};

// RFC 5322 simplified standard email regex
const EMAIL_SYNTAX_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

// RFC 2606 reserved TLDs & dummy/test domains that can never receive real email
const RESERVED_TEST_DOMAINS = new Set([
  'example.com', 'example.org', 'example.net', 'example.edu',
  'test.com', 'test.org', 'test.net', 'sample.com', 'sample.org',
  'fake.com', 'dummy.com', 'notvalid.com', 'testemail.com', 'mailtest.com',
  'invalid.com', 'nonexistent.com', 'fakeemail.com'
]);

const RESERVED_TLDS = ['.invalid', '.test', '.example', '.localhost', '.local'];

// Comprehensive set of known disposable and temporary email domains
const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com', 'tempmail.com', 'temp-mail.org', 'guerrillamail.com', 'guerrillamail.net',
  'guerrillamail.org', 'guerrillamail.biz', 'guerrillamailblock.com', '10minutemail.com',
  '10minutemail.net', 'throwawaymail.com', 'yopmail.com', 'yopmail.fr', 'yopmail.net',
  'trashmail.com', 'trashmail.net', 'trashmail.me', 'sharklasers.com', 'dispostable.com',
  'getairmail.com', 'maildrop.cc', 'inboxkitten.com', 'crazymailing.com', 'fakeinbox.com',
  'nada.ltd', 'mohmal.com', 'generator.email', 'mytemp.email', 'burnermail.io', 'dropmail.me',
  'fakemailgenerator.com', 'minutemailbox.com', 'emailondeck.com', 'temporary-mail.net',
  'tempmailaddress.com', 'disposablemail.com', 'armyspy.com', 'cuvox.de', 'dayrep.com',
  'fleckens.hu', 'gustr.com', 'jourrapide.com', 'rhyta.com', 'superrito.com', 'teleworm.us',
  'einrot.com', 'drdrb.com', 'spambog.com', 'spambog.de', 'binkmail.com', 'bobmail.info',
  'chammy.info', 'devnullmail.com', 'letthemeatspam.com', 'mailin8r.com', 'mailinator2.com',
  'notmailinator.com', 'reallymymail.com', 'reconmail.com', 'safetymail.info', 'sogetthis.com',
  'suremail.info', 'thisisnotmyrealemail.com', 'tradermail.info', 'veryrealemail.com',
  'zippymail.info', 'fastmail.fm', 'anonaddy.com', 'simplelogin.co', 'duck.com',
  'discard.email', 'trash-mail.at', 'mytempemail.com', 'mytrashmail.com', 'trashymail.com'
]);

// Generic role-based prefixes
const ROLE_BASED_PREFIXES = new Set([
  'info', 'support', 'sales', 'admin', 'administrator', 'contact', 'noreply', 'no-reply',
  'billing', 'help', 'marketing', 'jobs', 'careers', 'postmaster', 'hostmaster', 'webmaster',
  'office', 'team', 'hello', 'press', 'media', 'legal', 'compliance', 'abuse', 'security',
  'privacy', 'finance', 'accounting', 'operations', 'inquiries', 'feedback', 'service'
]);

/**
 * Timeout wrapper for promises
 */
const withTimeout = (promise, ms = 4000) => {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('DNS query timed out')), ms)
    )
  ]);
};

export const emailVerificationService = {
  /**
   * LEVEL A: Syntax & Format Validation
   * Returns { isValid, reason, syntax: 'valid' | 'invalid' }
   */
  checkFormat: (email = '') => {
    if (!email || typeof email !== 'string') {
      return { isValid: false, syntax: 'invalid', reason: 'Empty or missing email address' };
    }
    const trimmed = email.trim();
    if (trimmed.length > 254) {
      return { isValid: false, syntax: 'invalid', reason: 'Email exceeds maximum RFC length (254 chars)' };
    }
    if (!trimmed.includes('@')) {
      return { isValid: false, syntax: 'invalid', reason: 'Missing @ symbol' };
    }
    const parts = trimmed.split('@');
    if (parts.length !== 2) {
      return { isValid: false, syntax: 'invalid', reason: 'Email contains multiple @ symbols' };
    }
    const [local, domain] = parts;
    if (!local || local.length > 64) {
      return { isValid: false, syntax: 'invalid', reason: 'Local username portion is empty or exceeds 64 chars' };
    }
    if (!domain || domain.length > 255) {
      return { isValid: false, syntax: 'invalid', reason: 'Domain portion is empty or invalid' };
    }
    if (trimmed.includes('..')) {
      return { isValid: false, syntax: 'invalid', reason: 'Email contains invalid consecutive dots (..)' };
    }
    if (trimmed.startsWith('.') || trimmed.endsWith('.')) {
      return { isValid: false, syntax: 'invalid', reason: 'Email cannot start or end with a dot' };
    }
    if (domain.startsWith('-') || domain.endsWith('-')) {
      return { isValid: false, syntax: 'invalid', reason: 'Domain cannot start or end with a hyphen' };
    }
    if (!domain.includes('.')) {
      return { isValid: false, syntax: 'invalid', reason: 'Domain lacks top-level domain (TLD) extension' };
    }
    if (!EMAIL_SYNTAX_REGEX.test(trimmed)) {
      return { isValid: false, syntax: 'invalid', reason: 'Malformed email syntax format' };
    }
    return { isValid: true, syntax: 'valid' };
  },

  /**
   * Check for reserved RFC 2606 test domains / dummy domains
   */
  isTestOrReservedDomain: (domain = '') => {
    const d = domain.toLowerCase().trim();
    if (!d) return false;
    if (RESERVED_TEST_DOMAINS.has(d)) return true;
    for (const resDom of RESERVED_TEST_DOMAINS) {
      if (d === resDom || d.endsWith('.' + resDom)) return true;
    }
    for (const tld of RESERVED_TLDS) {
      if (d.endsWith(tld)) return true;
    }
    return false;
  },

  /**
   * LEVEL D: Disposable Domain Detection
   */
  isDisposableDomain: (domain = '') => {
    const d = domain.toLowerCase().trim();
    if (!d) return false;
    if (DISPOSABLE_DOMAINS.has(d)) return true;
    for (const disp of DISPOSABLE_DOMAINS) {
      if (d === disp || d.endsWith('.' + disp)) return true;
    }
    if (d.includes('tempmail') || d.includes('disposable') || d.includes('fakeinbox') || d.includes('throwaway')) {
      return true;
    }
    return false;
  },

  /**
   * LEVEL E: Role-Based Generic Address Detection
   */
  isRoleBased: (email = '') => {
    const local = email.split('@')[0]?.toLowerCase().trim();
    if (!local) return false;
    return ROLE_BASED_PREFIXES.has(local);
  },

  /**
   * LEVEL B & C: Domain & MX DNS Verification
   * Returns: { domainExists, mxFound, isNullMx, mxHost, domainStatus, mxStatus, isTimeout, reason }
   */
  checkDomainAndMx: async (domain = '') => {
    const d = domain.toLowerCase().trim();
    if (!d) {
      return {
        domainExists: false,
        mxFound: false,
        isNullMx: false,
        domainStatus: 'invalid',
        mxStatus: 'invalid',
        mxHost: null,
        reason: 'No domain provided'
      };
    }

    // Reserved / test domain check
    if (emailVerificationService.isTestOrReservedDomain(d)) {
      return {
        domainExists: false,
        mxFound: false,
        isNullMx: false,
        domainStatus: 'invalid',
        mxStatus: 'invalid',
        mxHost: null,
        reason: 'Reserved dummy or test domain (cannot receive email)'
      };
    }

    if (dnsCache.has(d)) {
      return dnsCache.get(d);
    }

    try {
      // 1. Resolve MX Records
      const mxRecords = await withTimeout(dnsPromises.resolveMx(d), 4000);

      if (Array.isArray(mxRecords) && mxRecords.length > 0) {
        // RFC 7505: Null MX check (exchange "." or "" explicitly refuses all mail)
        const isNullMx = mxRecords.some((r) => r.exchange === '.' || r.exchange === '');
        if (isNullMx) {
          const result = {
            domainExists: true,
            mxFound: false,
            isNullMx: true,
            domainStatus: 'valid',
            mxStatus: 'null_mx',
            mxHost: null,
            reason: 'Domain explicitly rejects incoming emails (Null MX configured)'
          };
          setBoundedCache(dnsCache, d, result);
          return result;
        }

        // Sort by priority and pick primary host
        mxRecords.sort((a, b) => a.priority - b.priority);
        const primaryHost = mxRecords[0].exchange;

        const result = {
          domainExists: true,
          mxFound: true,
          isNullMx: false,
          domainStatus: 'valid',
          mxStatus: 'valid',
          mxHost: primaryHost,
          reason: `Active mail exchange verified (${primaryHost})`
        };
        setBoundedCache(dnsCache, d, result);
        return result;
      }
    } catch (err) {
      // If code is ENODATA or ENOTFOUND, check A record to verify if domain exists
      if (err.code === 'ENODATA' || err.code === 'ENOTFOUND') {
        try {
          const aRecords = await withTimeout(dnsPromises.resolve4(d), 3000);
          if (Array.isArray(aRecords) && aRecords.length > 0) {
            // Domain exists, but has no MX records
            const result = {
              domainExists: true,
              mxFound: false,
              isNullMx: false,
              domainStatus: 'valid',
              mxStatus: 'invalid',
              mxHost: null,
              reason: 'Domain exists, but has no dedicated MX mail server records'
            };
            setBoundedCache(dnsCache, d, result);
            return result;
          }
        } catch {
          // Both MX and A lookup failed -> Domain does NOT exist
          const result = {
            domainExists: false,
            mxFound: false,
            isNullMx: false,
            domainStatus: 'invalid',
            mxStatus: 'invalid',
            mxHost: null,
            reason: 'Domain does not exist or has no active DNS records (NXDOMAIN)'
          };
          setBoundedCache(dnsCache, d, result);
          return result;
        }
      }

      const isNonExistent = err.code === 'ENOTFOUND' || err.code === 'NXDOMAIN' || err.code === 'ENODATA';
      const isTimeout = (err.message && err.message.includes('timed out')) || err.code === 'ETIMEDOUT';
      const isNetworkError = err.code === 'ECONNREFUSED' || err.code === 'ESERVFAIL' || err.code === 'ECONNRESET';

      const result = {
        domainExists: false,
        mxFound: false,
        isNullMx: false,
        domainStatus: isNonExistent ? 'invalid' : (isTimeout || isNetworkError) ? 'timeout' : 'invalid',
        mxStatus: (isTimeout || isNetworkError) ? 'timeout' : 'invalid',
        mxHost: null,
        isTimeout: isTimeout || isNetworkError,
        reason: isNonExistent
          ? 'Domain does not exist or has no mail servers (NXDOMAIN)'
          : (isTimeout || isNetworkError)
          ? 'DNS lookup timed out or DNS server unreachable'
          : `DNS query failed (${err.code || err.message})`
      };
      setBoundedCache(dnsCache, d, result);
      return result;
    }

    const fallbackResult = {
      domainExists: false,
      mxFound: false,
      isNullMx: false,
      domainStatus: 'invalid',
      mxStatus: 'invalid',
      mxHost: null,
      reason: 'No mail exchange records found for domain'
    };
    setBoundedCache(dnsCache, d, fallbackResult);
    return fallbackResult;
  },

  /**
   * LEVEL E: Direct Full Email & Mailbox Existence Verification
   * Performs an RFC-compliant SMTP RCPT TO handshake directly with the MX host
   * without sending an email message, to determine if the individual mailbox actually exists.
   * Matches the verification engine used by Find.io / Hunter.io / ZeroBounce.
   */
  checkMailboxSmtp: async (email, mxHost, domain) => {
    if (!email || !mxHost) {
      return { mailbox: 'unknown', deliverability: 'UNKNOWN', reason: 'Missing email or MX host' };
    }

    const cleanEmail = email.toLowerCase().trim();

    // Check mailbox cache first
    if (mailboxCache.has(cleanEmail)) {
      return mailboxCache.get(cleanEmail);
    }

    // Check if domain is a known catch-all domain
    if (catchAllCache.has(domain)) {
      const isCatchAll = catchAllCache.get(domain);
      if (isCatchAll) {
        const catchAllRes = {
          mailbox: 'catch-all',
          deliverability: 'CATCH_ALL',
          isCatchall: true,
          status: 'Catch-All',
          reason: `Catch-all domain (${domain}): Server accepts arbitrary addresses, mailbox existence unconfirmed`
        };
        setBoundedCache(mailboxCache, cleanEmail, catchAllRes);
        return catchAllRes;
      }
    }

    return new Promise((resolve) => {
      let resolved = false;
      let socket = null;

      const safeResolve = (res) => {
        if (!resolved) {
          resolved = true;
          try { if (socket) socket.destroy(); } catch (_) {}
          setBoundedCache(mailboxCache, cleanEmail, res);
          resolve(res);
        }
      };

      try {
        socket = net.createConnection(25, mxHost);
        socket.setTimeout(6000);
      } catch (connErr) {
        return safeResolve({
          mailbox: 'unknown',
          deliverability: 'UNKNOWN',
          status: 'Unknown',
          reason: `Connection error to mail server: ${connErr.message}`
        });
      }

      let step = 0;

      socket.on('data', (data) => {
        const msg = data.toString();

        if (step === 0 && msg.startsWith('220')) {
          step = 1;
          socket.write('HELO mailflow.app\r\n');
        } else if (step === 1 && msg.startsWith('250')) {
          step = 2;
          socket.write('MAIL FROM:<verify@mailflow.app>\r\n');
        } else if (step === 2 && msg.startsWith('250')) {
          step = 3;
          socket.write(`RCPT TO:<${cleanEmail}>\r\n`);
        } else if (step === 3) {
          if (msg.startsWith('250')) {
            // Target recipient accepted. Now check catch-all domain behavior
            step = 4;
            const probeUser = `mailflow_probe_${Date.now()}_${Math.floor(Math.random() * 9999)}@${domain}`;
            socket.write(`RCPT TO:<${probeUser}>\r\n`);
          } else if (
            msg.startsWith('550') ||
            msg.startsWith('551') ||
            msg.startsWith('552') ||
            msg.startsWith('553') ||
            msg.startsWith('554') ||
            msg.includes('does not exist') ||
            msg.includes('NoSuchUser') ||
            msg.includes('Recipient address rejected') ||
            msg.includes('User unknown') ||
            msg.includes('invalid recipient')
          ) {
            socket.write('RSET\r\nQUIT\r\n');
            safeResolve({
              mailbox: 'undeliverable',
              deliverability: 'UNDELIVERABLE',
              exists: false,
              status: 'Invalid',
              code: 550,
              reason: `Mailbox does not exist (SMTP 550: Remote mail server confirmed account does not exist)`
            });
          } else if (msg.startsWith('450') || msg.startsWith('451') || msg.startsWith('452')) {
            socket.write('RSET\r\nQUIT\r\n');
            safeResolve({
              mailbox: 'unknown',
              deliverability: 'UNKNOWN',
              status: 'Unknown',
              reason: `Remote server greylisting / temporary rate limit (${msg.substring(0, 50).trim()})`
            });
          } else {
            socket.write('RSET\r\nQUIT\r\n');
            safeResolve({
              mailbox: 'unknown',
              deliverability: 'UNKNOWN',
              status: 'Unknown',
              reason: `Inconclusive server response (${msg.substring(0, 50).trim()})`
            });
          }
        } else if (step === 4) {
          socket.write('RSET\r\nQUIT\r\n');
          if (msg.startsWith('250')) {
            // Both target address AND random probe address were accepted -> Catch-All Domain
            setBoundedCache(catchAllCache, domain, true);
            safeResolve({
              mailbox: 'catch-all',
              deliverability: 'CATCH_ALL',
              isCatchall: true,
              status: 'Catch-All',
              reason: `Catch-all domain (${domain}): Server accepts arbitrary addresses, mailbox existence unconfirmed`
            });
          } else {
            // Target address was accepted (250 OK) and random address was rejected -> Mailbox SPECIFICALLY exists!
            setBoundedCache(catchAllCache, domain, false);
            safeResolve({
              mailbox: 'deliverable',
              deliverability: 'DELIVERABLE',
              exists: true,
              status: 'Valid',
              reason: `Confirmed mailbox exists and is deliverable on ${mxHost}`
            });
          }
        }
      });

      socket.on('error', (err) => {
        safeResolve({
          mailbox: 'unknown',
          deliverability: 'UNKNOWN',
          status: 'Unknown',
          reason: `SMTP socket probe failed (${err.code || err.message})`
        });
      });

      socket.on('timeout', () => {
        safeResolve({
          mailbox: 'unknown',
          deliverability: 'UNKNOWN',
          status: 'Unknown',
          reason: 'SMTP mailbox connection timed out'
        });
      });
    });
  },

  /**
   * Check previous suppression / bounce history in database
   */
  checkSuppression: async (userId, email) => {
    if (!userId || !email) return { isSuppressed: false };
    const cleanEmail = email.toLowerCase().trim();

    try {
      const existingContact = await Contact.findOne({
        userId,
        email: cleanEmail,
        $or: [{ isUnsubscribed: true }, { isBounced: true }]
      }).lean();

      if (existingContact) {
        return {
          isSuppressed: true,
          reason: existingContact.isBounced
            ? `Previously bounced address (${existingContact.bounceReason || 'Hard bounce'})`
            : 'Address is on unsubscribe suppression list'
        };
      }

      const bouncedLog = await EmailLog.findOne({
        userId,
        recipientEmail: cleanEmail,
        status: 'bounced'
      }).lean();

      if (bouncedLog) {
        return {
          isSuppressed: true,
          reason: `Recorded bounce in previous campaign "${bouncedLog.subject || ''}"`
        };
      }
    } catch (err) {
      console.warn('[EmailVerify] Suppression check failed:', err.message);
    }

    return { isSuppressed: false };
  },

  /**
   * LEVEL F: Third-Party Email Verification Provider
   * Supports: ZeroBounce, NeverBounce, Bouncer, AbstractAPI
   * Returns:
   *   {
   *     configured: boolean,
   *     providerName: string,
   *     deliverability: 'DELIVERABLE' | 'UNDELIVERABLE' | 'RISKY' | 'CATCH_ALL' | 'UNKNOWN',
   *     mailbox: 'deliverable' | 'undeliverable' | 'risky' | 'catch-all' | 'unknown' | 'unverified',
   *     isCatchall: boolean,
   *     reason: string,
   *     error?: string
   *   }
   */
  checkExternalProvider: async (email) => {
    const apiKey = process.env.EMAIL_VERIFY_API_KEY;
    const provider = (process.env.EMAIL_VERIFY_PROVIDER || 'zerobounce').toLowerCase().trim();

    if (!apiKey) {
      return {
        configured: false,
        providerName: 'None',
        mailbox: 'unverified',
        deliverability: 'UNKNOWN',
        reason: 'No verification API configured'
      };
    }

    try {
      // 1. ZeroBounce
      if (provider === 'zerobounce') {
        const url = `https://api.zerobounce.net/v2/validate?api_key=${apiKey}&email=${encodeURIComponent(email)}`;
        const res = await withTimeout(fetch(url), 6000);
        if (res.status === 401 || res.status === 403) {
          return {
            configured: true,
            providerName: 'ZeroBounce',
            mailbox: 'unknown',
            deliverability: 'UNKNOWN',
            error: 'auth_failed',
            reason: 'ZeroBounce authentication failed (invalid API key)'
          };
        }
        if (!res.ok) {
          return {
            configured: true,
            providerName: 'ZeroBounce',
            mailbox: 'unknown',
            deliverability: 'UNKNOWN',
            error: `HTTP_${res.status}`,
            reason: `ZeroBounce API responded with status ${res.status}`
          };
        }
        const data = await res.json();
        const status = (data.status || '').toLowerCase();
        const subStatus = (data.sub_status || '').toLowerCase();

        if (status === 'valid') {
          return {
            configured: true,
            providerName: 'ZeroBounce',
            mailbox: 'deliverable',
            deliverability: 'DELIVERABLE',
            isCatchall: false,
            reason: 'ZeroBounce confirmed mailbox exists and is deliverable'
          };
        }
        if (status === 'invalid') {
          return {
            configured: true,
            providerName: 'ZeroBounce',
            mailbox: 'undeliverable',
            deliverability: 'UNDELIVERABLE',
            isCatchall: false,
            reason: `ZeroBounce confirmed mailbox is invalid (${subStatus || 'does not exist'})`
          };
        }
        if (status === 'catch-all') {
          return {
            configured: true,
            providerName: 'ZeroBounce',
            mailbox: 'catch-all',
            deliverability: 'CATCH_ALL',
            isCatchall: true,
            reason: 'Catch-all domain: Server accepts all addresses, mailbox existence unconfirmed'
          };
        }
        if (status === 'spamtrap' || status === 'abuse' || status === 'do_not_mail') {
          return {
            configured: true,
            providerName: 'ZeroBounce',
            mailbox: 'risky',
            deliverability: 'RISKY',
            isCatchall: false,
            reason: `ZeroBounce flagged as high risk (${status})`
          };
        }
        return {
          configured: true,
          providerName: 'ZeroBounce',
          mailbox: 'unknown',
          deliverability: 'UNKNOWN',
          reason: `ZeroBounce status inconclusive (${status})`
        };
      }

      // 2. NeverBounce
      if (provider === 'neverbounce') {
        const url = `https://api.neverbounce.com/v4/single/check?key=${apiKey}&email=${encodeURIComponent(email)}`;
        const res = await withTimeout(fetch(url), 6000);
        if (res.status === 401 || res.status === 403) {
          return {
            configured: true,
            providerName: 'NeverBounce',
            mailbox: 'unknown',
            deliverability: 'UNKNOWN',
            error: 'auth_failed',
            reason: 'NeverBounce authentication failed (invalid API key)'
          };
        }
        if (!res.ok) {
          return {
            configured: true,
            providerName: 'NeverBounce',
            mailbox: 'unknown',
            deliverability: 'UNKNOWN',
            error: `HTTP_${res.status}`,
            reason: `NeverBounce API responded with status ${res.status}`
          };
        }
        const data = await res.json();
        const result = (data.result || '').toLowerCase();

        if (result === 'valid') {
          return {
            configured: true,
            providerName: 'NeverBounce',
            mailbox: 'deliverable',
            deliverability: 'DELIVERABLE',
            isCatchall: false,
            reason: 'NeverBounce confirmed mailbox exists'
          };
        }
        if (result === 'invalid') {
          return {
            configured: true,
            providerName: 'NeverBounce',
            mailbox: 'undeliverable',
            deliverability: 'UNDELIVERABLE',
            isCatchall: false,
            reason: 'NeverBounce confirmed mailbox does not exist'
          };
        }
        if (result === 'catchall') {
          return {
            configured: true,
            providerName: 'NeverBounce',
            mailbox: 'catch-all',
            deliverability: 'CATCH_ALL',
            isCatchall: true,
            reason: 'Catch-all domain: Server accepts all addresses'
          };
        }
        if (result === 'disposable') {
          return {
            configured: true,
            providerName: 'NeverBounce',
            mailbox: 'risky',
            deliverability: 'RISKY',
            isCatchall: false,
            reason: 'NeverBounce flagged disposable email address'
          };
        }
        return {
          configured: true,
          providerName: 'NeverBounce',
          mailbox: 'unknown',
          deliverability: 'UNKNOWN',
          reason: `NeverBounce result inconclusive (${result})`
        };
      }

      // 3. Bouncer
      if (provider === 'bouncer') {
        const url = `https://api.usebouncer.com/v1/email/verify?email=${encodeURIComponent(email)}`;
        const res = await withTimeout(
          fetch(url, {
            headers: { 'x-api-key': apiKey }
          }),
          6000
        );
        if (res.status === 401 || res.status === 403) {
          return {
            configured: true,
            providerName: 'Bouncer',
            mailbox: 'unknown',
            deliverability: 'UNKNOWN',
            error: 'auth_failed',
            reason: 'Bouncer authentication failed (invalid API key)'
          };
        }
        if (!res.ok) {
          return {
            configured: true,
            providerName: 'Bouncer',
            mailbox: 'unknown',
            deliverability: 'UNKNOWN',
            error: `HTTP_${res.status}`,
            reason: `Bouncer API responded with status ${res.status}`
          };
        }
        const data = await res.json();
        const status = (data.status || '').toLowerCase();
        const subStatus = (data.sub_status || '').toLowerCase();

        if (status === 'deliverable') {
          if (subStatus === 'catch_all') {
            return {
              configured: true,
              providerName: 'Bouncer',
              mailbox: 'catch-all',
              deliverability: 'CATCH_ALL',
              isCatchall: true,
              reason: 'Catch-all domain confirmed by Bouncer'
            };
          }
          return {
            configured: true,
            providerName: 'Bouncer',
            mailbox: 'deliverable',
            deliverability: 'DELIVERABLE',
            isCatchall: false,
            reason: 'Bouncer verified mailbox as deliverable'
          };
        }
        if (status === 'undeliverable') {
          return {
            configured: true,
            providerName: 'Bouncer',
            mailbox: 'undeliverable',
            deliverability: 'UNDELIVERABLE',
            isCatchall: false,
            reason: `Bouncer confirmed address undeliverable (${subStatus || data.reason || 'invalid'})`
          };
        }
        if (status === 'risky') {
          if (subStatus === 'catch_all') {
            return {
              configured: true,
              providerName: 'Bouncer',
              mailbox: 'catch-all',
              deliverability: 'CATCH_ALL',
              isCatchall: true,
              reason: 'Catch-all domain confirmed by Bouncer'
            };
          }
          return {
            configured: true,
            providerName: 'Bouncer',
            mailbox: 'risky',
            deliverability: 'RISKY',
            isCatchall: false,
            reason: `Bouncer deliverability risk warning (${subStatus || data.reason || 'risky'})`
          };
        }
        return {
          configured: true,
          providerName: 'Bouncer',
          mailbox: 'unknown',
          deliverability: 'UNKNOWN',
          reason: 'Bouncer verification result inconclusive'
        };
      }

      // 4. AbstractAPI (Default fallback if specified)
      if (provider === 'abstract' || provider === 'abstractapi') {
        const url = `https://emailvalidation.abstractapi.com/v1/?api_key=${apiKey}&email=${encodeURIComponent(email)}`;
        const res = await withTimeout(fetch(url), 6000);
        if (res.status === 401 || res.status === 403) {
          return {
            configured: true,
            providerName: 'AbstractAPI',
            mailbox: 'unknown',
            deliverability: 'UNKNOWN',
            error: 'auth_failed',
            reason: 'AbstractAPI authentication failed (invalid API key)'
          };
        }
        if (!res.ok) {
          return {
            configured: true,
            providerName: 'AbstractAPI',
            mailbox: 'unknown',
            deliverability: 'UNKNOWN',
            error: `HTTP_${res.status}`,
            reason: `AbstractAPI responded with status ${res.status}`
          };
        }
        const data = await res.json();
        const deliverability = (data.deliverability || '').toUpperCase();
        const isCatchall = data.is_catchall_email?.value === true;

        if (isCatchall) {
          return {
            configured: true,
            providerName: 'AbstractAPI',
            mailbox: 'catch-all',
            deliverability: 'CATCH_ALL',
            isCatchall: true,
            reason: 'Catch-all domain: Server accepts all addresses, mailbox existence unconfirmed'
          };
        }
        if (deliverability === 'DELIVERABLE') {
          return {
            configured: true,
            providerName: 'AbstractAPI',
            mailbox: 'deliverable',
            deliverability: 'DELIVERABLE',
            isCatchall: false,
            reason: 'AbstractAPI confirmed mailbox exists and is deliverable'
          };
        }
        if (deliverability === 'UNDELIVERABLE') {
          return {
            configured: true,
            providerName: 'AbstractAPI',
            mailbox: 'undeliverable',
            deliverability: 'UNDELIVERABLE',
            isCatchall: false,
            reason: 'AbstractAPI confirmed mailbox does not exist'
          };
        }
        if (deliverability === 'RISKY') {
          return {
            configured: true,
            providerName: 'AbstractAPI',
            mailbox: 'risky',
            deliverability: 'RISKY',
            isCatchall: false,
            reason: 'AbstractAPI flagged address with deliverability risk'
          };
        }
        return {
          configured: true,
          providerName: 'AbstractAPI',
          mailbox: 'unknown',
          deliverability: 'UNKNOWN',
          reason: 'AbstractAPI verification result inconclusive'
        };
      }
    } catch (err) {
      const isTimeout = err.message && err.message.includes('timed out');
      return {
        configured: true,
        providerName: provider,
        mailbox: 'unknown',
        deliverability: 'UNKNOWN',
        error: isTimeout ? 'timeout' : err.message,
        reason: isTimeout
          ? `${provider} verification request timed out`
          : `External provider error: ${err.message}`
      };
    }

    return {
      configured: false,
      providerName: 'None',
      mailbox: 'unverified',
      deliverability: 'UNKNOWN',
      reason: 'No matching verification provider found'
    };
  },

  /**
   * Multi-Level Verification Pipeline for a single contact record or email string
   */
  verifyEmail: async (input = {}) => {
    const res = await emailVerificationService._verifyEmailCore(input);
    return attachVerificationMetadata(res);
  },

  _verifyEmailCore: async (input = {}) => {
    const params = typeof input === 'string' ? { email: input } : (input || {});
    const {
      name = '',
      email = '',
      company = '',
      userId = null,
      seenInFileSet = new Set(),
      existingDbSet = new Set()
    } = params;
    const rawEmail = String(email || '').trim();
    const cleanEmail = rawEmail.toLowerCase();

    // ==========================================
    // LEVEL A: Syntax & Format Validation
    // ==========================================
    const formatCheck = emailVerificationService.checkFormat(cleanEmail);
    if (!formatCheck.isValid) {
      return {
        name,
        email: rawEmail || email,
        company,
        syntax: 'invalid',
        domain: 'invalid',
        mx: 'skipped',
        mailbox: 'skipped',
        status: 'Invalid',
        reason: formatCheck.reason,
        mxHost: null,
        domainStatus: 'Invalid',
        mxRecordStatus: 'Not Checked',
        disposableStatus: 'No',
        isDisposable: false,
        isRoleBased: false,
        canImport: false,
        spamScore: 1.0,
        verificationProvider: 'Syntax Validator'
      };
    }

    const [localPart, domain] = cleanEmail.split('@');

    // ==========================================
    // In-File Duplicate Detection
    // ==========================================
    if (seenInFileSet.has(cleanEmail)) {
      return {
        name,
        email: cleanEmail,
        company,
        syntax: 'valid',
        domain: 'valid',
        mx: 'skipped',
        mailbox: 'skipped',
        status: 'Duplicate',
        reason: 'Duplicate email address within uploaded file',
        mxHost: null,
        domainStatus: 'Duplicate',
        mxRecordStatus: 'Skipped',
        disposableStatus: 'No',
        isDisposable: false,
        isRoleBased: false,
        canImport: false,
        spamScore: 0.2,
        verificationProvider: 'Deduplication Engine'
      };
    }
    seenInFileSet.add(cleanEmail);

    // ==========================================
    // In-Database Duplicate Detection
    // ==========================================
    if (existingDbSet.has(cleanEmail)) {
      return {
        name,
        email: cleanEmail,
        company,
        syntax: 'valid',
        domain: 'valid',
        mx: 'skipped',
        mailbox: 'skipped',
        status: 'Duplicate',
        reason: 'Email address already exists in contacts database',
        mxHost: null,
        domainStatus: 'Duplicate',
        mxRecordStatus: 'Skipped',
        disposableStatus: 'No',
        isDisposable: false,
        isRoleBased: false,
        isDuplicate: true,
        canImport: false,
        spamScore: 0.2,
        verificationProvider: 'Deduplication Engine'
      };
    }

    // ==========================================
    // LEVEL D & E Pre-computation
    // ==========================================
    const isDisposable = emailVerificationService.isDisposableDomain(domain);
    const isRole = emailVerificationService.isRoleBased(cleanEmail);

    // LEVEL D: Disposable Burner Email Detection (Immediate flag)
    if (isDisposable) {
      return {
        name,
        email: cleanEmail,
        company,
        syntax: 'valid',
        domain: 'valid',
        mx: 'skipped',
        mailbox: 'risky',
        status: 'Risky',
        reason: `Known temporary or disposable email provider (${domain})`,
        mxHost: null,
        domainStatus: 'Disposable Domain',
        mxRecordStatus: 'Disposable / Burner',
        disposableStatus: 'Yes',
        isDisposable: true,
        isRoleBased: false,
        canImport: false,
        spamScore: 0.95,
        verificationProvider: 'Disposable Filter'
      };
    }

    // ==========================================
    // Suppression List / Historical Bounce Check
    // ==========================================
    if (userId) {
      const supp = await emailVerificationService.checkSuppression(userId, cleanEmail);
      if (supp.isSuppressed) {
        return {
          name,
          email: cleanEmail,
          company,
          syntax: 'valid',
          domain: 'valid',
          mx: 'skipped',
          mailbox: 'risky',
          status: 'Risky',
          reason: supp.reason,
          mxHost: null,
          domainStatus: 'Suppressed',
          mxRecordStatus: 'Excluded',
          disposableStatus: 'No',
          isDisposable: false,
          isRoleBased: isRole,
          canImport: false,
          spamScore: 0.95,
          verificationProvider: 'Suppression Ledger'
        };
      }
    }

    // ==========================================
    // LEVEL B & C: Domain Existence & MX Records
    // ==========================================
    const dnsResult = await emailVerificationService.checkDomainAndMx(domain);

    // DNS Timeout
    if (dnsResult.isTimeout) {
      return {
        name,
        email: cleanEmail,
        company,
        syntax: 'valid',
        domain: 'timeout',
        mx: 'timeout',
        mailbox: 'unknown',
        status: 'Unknown',
        reason: 'DNS lookup timed out while resolving domain mail servers',
        mxHost: null,
        domainStatus: 'Lookup Timeout',
        mxRecordStatus: 'Unknown',
        disposableStatus: 'No',
        isDisposable: false,
        isRoleBased: isRole,
        canImport: false,
        spamScore: 0.5,
        verificationProvider: 'DNS Engine'
      };
    }

    // Domain NXDOMAIN
    if (!dnsResult.domainExists) {
      return {
        name,
        email: cleanEmail,
        company,
        syntax: 'valid',
        domain: 'invalid',
        mx: 'invalid',
        mailbox: 'undeliverable',
        status: 'Invalid',
        reason: 'Domain does not exist or has no active DNS records (NXDOMAIN)',
        mxHost: null,
        domainStatus: 'Non-Existent',
        mxRecordStatus: 'Failed',
        disposableStatus: 'No',
        isDisposable: false,
        isRoleBased: isRole,
        canImport: false,
        spamScore: 1.0,
        verificationProvider: 'DNS Engine'
      };
    }

    // Null MX Check (RFC 7505)
    if (dnsResult.isNullMx) {
      return {
        name,
        email: cleanEmail,
        company,
        syntax: 'valid',
        domain: 'valid',
        mx: 'null_mx',
        mailbox: 'undeliverable',
        status: 'Invalid',
        reason: 'Domain explicitly rejects incoming emails (Null MX configured)',
        mxHost: null,
        domainStatus: 'Active',
        mxRecordStatus: 'Null MX (Rejects Mail)',
        disposableStatus: 'No',
        isDisposable: false,
        isRoleBased: isRole,
        canImport: false,
        spamScore: 1.0,
        verificationProvider: 'DNS Engine'
      };
    }

    // Missing MX Records
    if (!dnsResult.mxFound) {
      return {
        name,
        email: cleanEmail,
        company,
        syntax: 'valid',
        domain: dnsResult.domainStatus || (dnsResult.domainExists ? 'valid' : 'invalid'),
        mx: 'invalid',
        mailbox: 'undeliverable',
        status: 'Invalid',
        reason: dnsResult.reason || 'No valid mail exchange (MX) records found for domain',
        mxHost: null,
        domainStatus: dnsResult.domainStatus === 'timeout' ? 'Lookup Timeout' : dnsResult.domainExists ? 'Active' : 'Non-Existent',
        mxRecordStatus: 'No MX Records',
        disposableStatus: 'No',
        isDisposable: false,
        isRoleBased: isRole,
        canImport: false,
        spamScore: 0.85,
        verificationProvider: 'DNS Engine'
      };
    }

    // ==========================================
    // LEVEL F: Mailbox Verification via External Provider
    // & LEVEL G: Catch-All Domain Detection
    // ==========================================
    const extApi = await emailVerificationService.checkExternalProvider(cleanEmail);

    if (extApi.configured) {
      const providerLabel = extApi.providerName || 'Verification Provider';

      // 1. Provider Auth Failed or Request Timed Out -> UNKNOWN
      if (extApi.error === 'auth_failed') {
        return {
          name,
          email: cleanEmail,
          company,
          syntax: 'valid',
          domain: 'valid',
          mx: 'valid',
          mailbox: 'unknown',
          status: 'Unknown',
          reason: `Verification provider (${providerLabel}) authentication failed. Mailbox could not be verified.`,
          mxHost: dnsResult.mxHost,
          domainStatus: 'Active',
          mxRecordStatus: `Active (${dnsResult.mxHost})`,
          disposableStatus: 'No',
          isDisposable: false,
          isRoleBased: isRole,
          canImport: false,
          spamScore: 0.5,
          verificationProvider: providerLabel
        };
      }

      if (extApi.error === 'timeout') {
        return {
          name,
          email: cleanEmail,
          company,
          syntax: 'valid',
          domain: 'valid',
          mx: 'valid',
          mailbox: 'unknown',
          status: 'Unknown',
          reason: `Verification provider (${providerLabel}) timed out. Mailbox could not be verified.`,
          mxHost: dnsResult.mxHost,
          domainStatus: 'Active',
          mxRecordStatus: `Active (${dnsResult.mxHost})`,
          disposableStatus: 'No',
          isDisposable: false,
          isRoleBased: isRole,
          canImport: false,
          spamScore: 0.5,
          verificationProvider: providerLabel
        };
      }

      // 2. Provider confirmed undeliverable / invalid -> INVALID
      if (extApi.deliverability === 'UNDELIVERABLE' || extApi.mailbox === 'undeliverable') {
        return {
          name,
          email: cleanEmail,
          company,
          syntax: 'valid',
          domain: 'valid',
          mx: 'valid',
          mailbox: 'undeliverable',
          status: 'Invalid',
          reason: extApi.reason || `Mailbox does not exist (${providerLabel})`,
          mxHost: dnsResult.mxHost,
          domainStatus: 'Active',
          mxRecordStatus: `Active (${dnsResult.mxHost})`,
          disposableStatus: 'No',
          isDisposable: false,
          isRoleBased: isRole,
          canImport: false,
          spamScore: 0.9,
          verificationProvider: providerLabel
        };
      }

      // 3. Catch-all domain detected -> CATCH-ALL (Never mark as Valid)
      if (extApi.deliverability === 'CATCH_ALL' || extApi.mailbox === 'catch-all' || extApi.isCatchall) {
        return {
          name,
          email: cleanEmail,
          company,
          syntax: 'valid',
          domain: 'valid',
          mx: 'valid',
          mailbox: 'catch-all',
          status: 'Catch-All',
          reason: extApi.reason || 'Catch-all domain: Server accepts all addresses, mailbox existence unconfirmed',
          mxHost: dnsResult.mxHost,
          domainStatus: 'Catch-All Domain',
          mxRecordStatus: `Active (${dnsResult.mxHost})`,
          disposableStatus: 'No',
          isDisposable: false,
          isRoleBased: isRole,
          canImport: false,
          spamScore: 0.45,
          verificationProvider: providerLabel
        };
      }

      // 4. Provider flagged deliverability risk -> RISKY
      if (extApi.deliverability === 'RISKY' || extApi.mailbox === 'risky') {
        return {
          name,
          email: cleanEmail,
          company,
          syntax: 'valid',
          domain: 'valid',
          mx: 'valid',
          mailbox: 'risky',
          status: 'Risky',
          reason: extApi.reason || `High bounce risk flagged by ${providerLabel}`,
          mxHost: dnsResult.mxHost,
          domainStatus: 'Active',
          mxRecordStatus: `Active (${dnsResult.mxHost})`,
          disposableStatus: 'No',
          isDisposable: false,
          isRoleBased: isRole,
          canImport: false,
          spamScore: 0.7,
          verificationProvider: providerLabel
        };
      }

      // 5. Inconclusive provider result -> UNKNOWN
      if (extApi.deliverability === 'UNKNOWN' || extApi.mailbox === 'unknown') {
        return {
          name,
          email: cleanEmail,
          company,
          syntax: 'valid',
          domain: 'valid',
          mx: 'valid',
          mailbox: 'unknown',
          status: 'Unknown',
          reason: extApi.reason || `Provider (${providerLabel}) result inconclusive`,
          mxHost: dnsResult.mxHost,
          domainStatus: 'Active',
          mxRecordStatus: `Active (${dnsResult.mxHost})`,
          disposableStatus: 'No',
          isDisposable: false,
          isRoleBased: isRole,
          canImport: false,
          spamScore: 0.5,
          verificationProvider: providerLabel
        };
      }

      // 6. Confirmed Deliverable by Provider
      if (extApi.deliverability === 'DELIVERABLE' || extApi.mailbox === 'deliverable') {
        // If Role-based: must be marked Role-Based status
        if (isRole) {
          return {
            name,
            email: cleanEmail,
            company,
            syntax: 'valid',
            domain: 'valid',
            mx: 'valid',
            mailbox: 'deliverable',
            status: 'Role-Based',
            reason: `Role-based address (${localPart}@). Mailbox deliverable verified by ${providerLabel}. Requires approval.`,
            mxHost: dnsResult.mxHost,
            domainStatus: 'Active',
            mxRecordStatus: `Active (${dnsResult.mxHost})`,
            disposableStatus: 'No',
            isDisposable: false,
            isRoleBased: true,
            canImport: false, // Requires approval
            spamScore: 0.3,
            verificationProvider: providerLabel
          };
        }

        // Fully Valid & Deliverable!
        return {
          name,
          email: cleanEmail,
          company,
          syntax: 'valid',
          domain: 'valid',
          mx: 'valid',
          mailbox: 'deliverable',
          status: 'Valid',
          reason: `Mailbox verified deliverable via ${providerLabel}`,
          mxHost: dnsResult.mxHost,
          domainStatus: 'Active',
          mxRecordStatus: `Active (${dnsResult.mxHost})`,
          disposableStatus: 'No',
          isDisposable: false,
          isRoleBased: false,
          canImport: true,
          spamScore: 0.02,
          verificationProvider: providerLabel
        };
      }
    }

    // ================================================================
    // FULL EMAIL MAILBOX EXISTENCE VERIFICATION (Find.io / Hunter.io Engine)
    // Connect directly to the domain's mail server via SMTP RCPT TO
    // to check whether this individual user mailbox actually exists.
    // ================================================================
    const smtpRes = await emailVerificationService.checkMailboxSmtp(cleanEmail, dnsResult.mxHost, domain);

    // 1. Mailbox confirmed does NOT exist -> INVALID
    if (smtpRes.deliverability === 'UNDELIVERABLE' || smtpRes.mailbox === 'undeliverable') {
      return {
        name,
        email: cleanEmail,
        company,
        syntax: 'valid',
        domain: 'valid',
        mx: 'valid',
        mailbox: 'undeliverable',
        status: 'Invalid',
        reason: smtpRes.reason || 'Mailbox does not exist (SMTP 550: Remote mail server confirmed account does not exist)',
        mxHost: dnsResult.mxHost,
        domainStatus: 'Active',
        mxRecordStatus: `Active (${dnsResult.mxHost})`,
        disposableStatus: 'No',
        isDisposable: false,
        isRoleBased: isRole,
        canImport: false,
        spamScore: 1.0,
        verificationProvider: 'SMTP Mailbox Engine'
      };
    }

    // 2. Catch-all domain detected -> CATCH-ALL (Never classify as Valid)
    if (smtpRes.deliverability === 'CATCH_ALL' || smtpRes.isCatchall) {
      return {
        name,
        email: cleanEmail,
        company,
        syntax: 'valid',
        domain: 'valid',
        mx: 'valid',
        mailbox: 'catch-all',
        status: 'Catch-All',
        reason: smtpRes.reason || 'Catch-all domain: Server accepts arbitrary addresses, mailbox existence unconfirmed',
        mxHost: dnsResult.mxHost,
        domainStatus: 'Catch-All Domain',
        mxRecordStatus: `Active (${dnsResult.mxHost})`,
        disposableStatus: 'No',
        isDisposable: false,
        isRoleBased: isRole,
        canImport: false,
        spamScore: 0.45,
        verificationProvider: 'SMTP Catch-All Detector'
      };
    }

    // 3. Mailbox confirmed exists and deliverable -> VALID
    if (smtpRes.deliverability === 'DELIVERABLE' || smtpRes.mailbox === 'deliverable') {
      if (isRole) {
        return {
          name,
          email: cleanEmail,
          company,
          syntax: 'valid',
          domain: 'valid',
          mx: 'valid',
          mailbox: 'deliverable',
          status: 'Role-Based',
          reason: `Role-based address (${localPart}@). Mailbox active and verified on ${dnsResult.mxHost}. Requires approval.`,
          mxHost: dnsResult.mxHost,
          domainStatus: 'Active',
          mxRecordStatus: `Active (${dnsResult.mxHost})`,
          disposableStatus: 'No',
          isDisposable: false,
          isRoleBased: true,
          canImport: false,
          spamScore: 0.25,
          verificationProvider: 'SMTP Mailbox Engine'
        };
      }

      return {
        name,
        email: cleanEmail,
        company,
        syntax: 'valid',
        domain: 'valid',
        mx: 'valid',
        mailbox: 'deliverable',
        status: 'Valid',
        reason: smtpRes.reason || `Confirmed mailbox exists and is deliverable on ${dnsResult.mxHost}`,
        mxHost: dnsResult.mxHost,
        domainStatus: 'Active',
        mxRecordStatus: `Active (${dnsResult.mxHost})`,
        disposableStatus: 'No',
        isDisposable: false,
        isRoleBased: false,
        canImport: true,
        spamScore: 0.01,
        verificationProvider: 'SMTP Mailbox Engine'
      };
    }

    // 4. Inconclusive or Timeout -> UNKNOWN (Do not mark as Valid!)
    return {
      name,
      email: cleanEmail,
      company,
      syntax: 'valid',
      domain: 'valid',
      mx: 'valid',
      mailbox: 'unknown',
      status: 'Unknown',
      reason: smtpRes.reason || 'Mailbox existence unconfirmed: Server did not respond to mailbox verification probe',
      mxHost: dnsResult.mxHost,
      domainStatus: 'Active',
      mxRecordStatus: `Active (${dnsResult.mxHost})`,
      disposableStatus: 'No',
      isDisposable: false,
      isRoleBased: isRole,
      canImport: false,
      spamScore: 0.5,
      verificationProvider: 'SMTP Mailbox Engine'
    };
  },

  /**
   * Batch verification runner with concurrency
   */
  verifyBatch: async ({ rawContacts, userId }) => {
    let existingDbSet = new Set();
    if (userId) {
      try {
        const existingDb = await Contact.find({ userId }).select('email').lean();
        existingDbSet = new Set(existingDb.map((c) => c.email.toLowerCase().trim()));
      } catch (err) {
        console.warn('[verifyBatch] Failed to fetch existing contacts:', err.message);
      }
    }

    const seenInFileSet = new Set();
    const verifiedList = [];
    const concurrency = 8; // Process 8 emails concurrently for performance

    for (let i = 0; i < rawContacts.length; i += concurrency) {
      const slice = rawContacts.slice(i, i + concurrency);
      const batchResults = await Promise.all(
        slice.map((item, idx) =>
          emailVerificationService.verifyEmail({
            name: item.name || '',
            email: item.email || '',
            company: item.company || '',
            userId,
            seenInFileSet,
            existingDbSet
          }).then((res) => ({ ...res, id: `row-${i + idx + 1}`, originalRow: i + idx + 1 }))
        )
      );
      verifiedList.push(...batchResults);
    }

    // Summary counts
    const summary = {
      total: verifiedList.length,
      valid: verifiedList.filter((v) => v.status === 'Valid').length,
      invalid: verifiedList.filter((v) => v.status === 'Invalid').length,
      risky: verifiedList.filter((v) => v.status === 'Risky').length,
      roleBased: verifiedList.filter((v) => v.status === 'Role-Based').length,
      catchAll: verifiedList.filter((v) => v.status === 'Catch-All').length,
      duplicate: verifiedList.filter((v) => v.status === 'Duplicate').length,
      unknown: verifiedList.filter((v) => v.status === 'Unknown').length
    };

    return {
      summary,
      results: verifiedList
    };
  },

  /**
   * Generate downloadable verification report in Excel or CSV format
   * Columns: Email Address, Contact Name, Company, Syntax, Domain, MX, Mailbox, Final Status, Reason, Disposable, Role-Based, Date
   */
  generateReport: ({ results, filename = 'Email_Verification_Report', format = 'xlsx' }) => {
    const reportRows = results.map((r, index) => ({
      '#': index + 1,
      'Email Address': sanitizeSpreadsheetCell(r.email),
      'Contact Name': sanitizeSpreadsheetCell(r.name || ''),
      Company: sanitizeSpreadsheetCell(r.company || ''),
      Syntax: sanitizeSpreadsheetCell(r.syntax || 'N/A'),
      Domain: sanitizeSpreadsheetCell(r.domain || r.domainStatus || 'N/A'),
      'MX Records': sanitizeSpreadsheetCell(r.mx || (r.mxHost ? `Active (${r.mxHost})` : 'N/A')),
      'Mailbox Verification': sanitizeSpreadsheetCell(r.mailbox || 'unverified'),
      'Final Status': sanitizeSpreadsheetCell(r.status),
      Confidence: `${r.verificationConfidence ?? 0}%`,
      Method: sanitizeSpreadsheetCell(r.verificationMethod || ''),
      'Verification Reason': sanitizeSpreadsheetCell(r.reason),
      'Disposable Email': r.isDisposable ? 'Yes' : 'No',
      'Role-Based': r.isRoleBased ? 'Yes' : 'No',
      'Verification Date': new Date().toISOString().split('T')[0]
    }));

    const worksheet = XLSX.utils.json_to_sheet(reportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Verification Results');

    if (format === 'csv') {
      const csvOutput = XLSX.utils.sheet_to_csv(worksheet);
      return {
        buffer: Buffer.from(csvOutput, 'utf-8'),
        contentType: 'text/csv',
        filename: `${filename}.csv`
      };
    }

    const xlsxBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    return {
      buffer: xlsxBuffer,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      filename: `${filename}.xlsx`
    };
  }
};
