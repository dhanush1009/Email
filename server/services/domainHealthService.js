import dns from 'dns';

const dnsPromises = dns.promises;

const withTimeout = (promise, ms = 4000) =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('DNS query timed out')), ms))
  ]);

const COMMON_DKIM_SELECTORS = ['default', 'google', 'selector1', 'selector2', 'k1', 'brevo', 'mail'];

/**
 * Check SPF, DKIM, and DMARC DNS authentication records for a domain.
 * Never claims an email/domain is authenticated unless actual DNS TXT records validate.
 */
export const domainHealthService = {
  checkDomainHealth: async (rawDomainOrEmail = '', customDkimSelector = '') => {
    const cleaned = String(rawDomainOrEmail || '').trim().toLowerCase();
    const domain = cleaned.includes('@') ? cleaned.split('@')[1] : cleaned;

    if (!domain || !domain.includes('.')) {
      return {
        domain: domain || '',
        checkedAt: new Date().toISOString(),
        error: 'Valid domain name is required (e.g., company.com).',
        spf: { found: false, status: 'invalid', record: null, issues: ['Invalid domain'] },
        dkim: { found: false, status: 'unverified', selector: null, record: null },
        dmarc: { found: false, status: 'missing', policy: null, record: null },
        mx: { found: false, hosts: [] },
        overallScore: 0,
        recommendations: ['Provide a valid domain name to inspect DNS authentication records.']
      };
    }

    const errors = [];
    const recommendations = [];

    // 1. MX Records
    const mxResult = { found: false, hosts: [] };
    try {
      const mxRecords = await withTimeout(dnsPromises.resolveMx(domain), 4000);
      if (Array.isArray(mxRecords) && mxRecords.length > 0) {
        const sorted = mxRecords.sort((a, b) => a.priority - b.priority);
        mxResult.found = true;
        mxResult.hosts = sorted.map((r) => ({ exchange: r.exchange, priority: r.priority }));
      }
    } catch (err) {
      errors.push(`MX lookup: ${err.code || err.message}`);
    }

    // 2. SPF TXT Record
    const spfResult = { found: false, status: 'missing', record: null, issues: [] };
    try {
      const txtRecords = await withTimeout(dnsPromises.resolveTxt(domain), 4000);
      const flatTxt = txtRecords.map((chunks) => chunks.join(''));
      const spfRecords = flatTxt.filter((r) => /^v=spf1\b/i.test(r.trim()));

      if (spfRecords.length === 1) {
        const rec = spfRecords[0];
        spfResult.found = true;
        spfResult.record = rec;
        if (/\+all\b/i.test(rec)) {
          spfResult.status = 'weak';
          spfResult.issues.push('Contains "+all", which allows any server to spoof your domain.');
          recommendations.push('Replace "+all" with "~all" (softfail) or "-all" (hardfail) in your SPF record.');
        } else if (/\?all\b/i.test(rec)) {
          spfResult.status = 'weak';
          spfResult.issues.push('Contains "?all" (neutral), offering no anti-spoofing enforcement.');
          recommendations.push('Change "?all" to "~all" or "-all" in your SPF TXT record.');
        } else {
          spfResult.status = 'valid';
        }
      } else if (spfRecords.length > 1) {
        spfResult.found = true;
        spfResult.record = spfRecords.join(' | ');
        spfResult.status = 'invalid';
        spfResult.issues.push('Multiple SPF TXT records detected. RFC 7208 permits only one SPF record per domain.');
        recommendations.push('Merge multiple v=spf1 records into a single TXT record.');
      } else {
        recommendations.push(`Add an SPF TXT record on ${domain}: "v=spf1 include:_spf.google.com ~all" (adjust for your ESP).`);
      }
    } catch (err) {
      errors.push(`SPF lookup: ${err.code || err.message}`);
      recommendations.push(`Ensure DNS TXT queries succeed for ${domain} and publish an SPF record.`);
    }

    // 3. DMARC TXT Record (_dmarc.<domain>)
    const dmarcResult = { found: false, status: 'missing', policy: null, record: null, rua: null };
    try {
      const dmarcTxt = await withTimeout(dnsPromises.resolveTxt(`_dmarc.${domain}`), 4000);
      const flatDmarc = dmarcTxt.map((chunks) => chunks.join(''));
      const dmarcRec = flatDmarc.find((r) => /^v=DMARC1\b/i.test(r.trim()));
      if (dmarcRec) {
        dmarcResult.found = true;
        dmarcResult.record = dmarcRec;
        const policyMatch = dmarcRec.match(/\bp=([a-z]+)/i);
        const ruaMatch = dmarcRec.match(/\brua=([^;]+)/i);
        dmarcResult.policy = policyMatch ? policyMatch[1].toLowerCase() : 'unknown';
        dmarcResult.rua = ruaMatch ? ruaMatch[1].trim() : null;
        if (dmarcResult.policy === 'none') {
          dmarcResult.status = 'monitoring';
          recommendations.push('Upgrade DMARC policy from p=none to p=quarantine or p=reject once reports verify alignment.');
        } else if (dmarcResult.policy === 'quarantine' || dmarcResult.policy === 'reject') {
          dmarcResult.status = 'enforced';
        } else {
          dmarcResult.status = 'partial';
        }
      } else {
        recommendations.push(`Publish DMARC TXT record at _dmarc.${domain}: "v=DMARC1; p=quarantine; rua=mailto:dmarc@${domain}"`);
      }
    } catch (err) {
      if (err.code !== 'ENOTFOUND' && err.code !== 'ENODATA') {
        errors.push(`DMARC lookup: ${err.code || err.message}`);
      }
      recommendations.push(`Publish a DMARC TXT record at _dmarc.${domain} (e.g., "v=DMARC1; p=none; rua=mailto:dmarc@${domain}").`);
    }

    // 4. DKIM TXT Record check (custom selector or common ESP selectors)
    const selectorsToProbe = customDkimSelector
      ? [String(customDkimSelector).trim(), ...COMMON_DKIM_SELECTORS.filter((s) => s !== customDkimSelector)]
      : COMMON_DKIM_SELECTORS;

    const dkimResult = { found: false, status: 'missing_or_custom_selector', selector: null, record: null };
    for (const selector of selectorsToProbe.slice(0, 8)) {
      if (!selector) continue;
      try {
        const dkimTxt = await withTimeout(dnsPromises.resolveTxt(`${selector}._domainkey.${domain}`), 2500);
        const joined = dkimTxt.map((c) => c.join('')).find((r) => /v=DKIM1|k=rsa|p=/i.test(r));
        if (joined) {
          dkimResult.found = true;
          dkimResult.status = 'valid';
          dkimResult.selector = selector;
          dkimResult.record = joined.slice(0, 180) + (joined.length > 180 ? '...' : '');
          break;
        }
      } catch {
        // Continue probing remaining selectors
      }
    }

    if (!dkimResult.found) {
      recommendations.push(
        customDkimSelector
          ? `DKIM record not found at ${customDkimSelector}._domainkey.${domain}. Verify selector in your email provider DNS settings.`
          : 'No standard DKIM selector detected (default, google, selector1, selector2, k1, brevo). Specify your ESP selector or publish a DKIM key.'
      );
    }

    let overallScore = 0;
    if (mxResult.found) overallScore += 25;
    if (spfResult.status === 'valid') overallScore += 25;
    else if (spfResult.found) overallScore += 10;
    if (dkimResult.found) overallScore += 25;
    if (dmarcResult.status === 'enforced') overallScore += 25;
    else if (dmarcResult.found) overallScore += 15;

    return {
      domain,
      checkedAt: new Date().toISOString(),
      authenticated: spfResult.status === 'valid' && dkimResult.found && dmarcResult.found,
      overallScore,
      mx: mxResult,
      spf: spfResult,
      dkim: dkimResult,
      dmarc: dmarcResult,
      dnsErrors: errors,
      recommendations
    };
  }
};
