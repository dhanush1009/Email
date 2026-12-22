import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import { verificationService } from '../services/verificationService';
import api from '../services/api';
import {
  Server,
  User,
  ShieldCheck,
  CheckCircle2,
  Loader2,
  Zap,
  Inbox,
  Key,
  AlertTriangle
} from 'lucide-react';

const SettingsPage = () => {
  const { user, updateProfile } = useAuth();
  const { success, error, warning } = useNotification();

  // User Profile
  const [name, setName] = useState(user?.name || '');
  const [company, setCompany] = useState(user?.company || '');

  // SMTP Settings
  const [smtpHost, setSmtpHost] = useState(user?.smtpSettings?.host || 'smtp-relay.brevo.com');
  const [smtpPort, setSmtpPort] = useState(user?.smtpSettings?.port || 587);
  const [smtpUser, setSmtpUser] = useState(user?.smtpSettings?.user || '');
  const [smtpPass, setSmtpPass] = useState('');
  const [fromEmail, setFromEmail] = useState(user?.smtpSettings?.fromEmail || '');
  const [fromName, setFromName] = useState(user?.smtpSettings?.fromName || 'MailFlow Platform');

  // IMAP Settings
  const [imapHost, setImapHost] = useState(user?.imapSettings?.host || '');
  const [imapPort, setImapPort] = useState(user?.imapSettings?.port || 993);
  const [imapUser, setImapUser] = useState(user?.imapSettings?.user || '');
  const [imapPass, setImapPass] = useState('');

  // Brevo API Key
  const [brevoApiKey, setBrevoApiKey] = useState('');

  // Domain Auth Health
  const [domainToCheck, setDomainToCheck] = useState('');
  const [dkimSelector, setDkimSelector] = useState('');
  const [domainHealth, setDomainHealth] = useState(null);
  const [checkingDomain, setCheckingDomain] = useState(false);

  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    setName(user.name || '');
    setCompany(user.company || '');
    setSmtpHost(user.smtpSettings?.host || 'smtp-relay.brevo.com');
    setSmtpPort(user.smtpSettings?.port || 587);
    setSmtpUser(user.smtpSettings?.user || '');
    setFromEmail(user.smtpSettings?.fromEmail || '');
    setFromName(user.smtpSettings?.fromName || 'MailFlow Platform');
    setImapHost(user.imapSettings?.host || '');
    setImapPort(user.imapSettings?.port || 993);
    setImapUser(user.imapSettings?.user || '');
    if (!domainToCheck) {
      const sourceEmail = user.smtpSettings?.fromEmail || user.email || '';
      if (sourceEmail.includes('@')) {
        setDomainToCheck(sourceEmail.split('@')[1]);
      }
    }
  }, [user]);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    const numericPort = Number(smtpPort);
    if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
      error('SMTP port must be between 1 and 65535.');
      return;
    }

    setIsSaving(true);
    try {
      await updateProfile({
        name,
        company,
        brevoApiKey: brevoApiKey.trim() ? brevoApiKey.trim() : undefined,
        smtpSettings: {
          host: smtpHost,
          port: numericPort,
          user: smtpUser,
          pass: smtpPass.trim() ? smtpPass : undefined,
          fromEmail,
          fromName
        },
        imapSettings: {
          host: imapHost,
          port: Number(imapPort) || 993,
          user: imapUser,
          pass: imapPass.trim() ? imapPass : undefined
        }
      });
      setSmtpPass('');
      setImapPass('');
      setBrevoApiKey('');
      success('Settings encrypted & updated successfully!');
    } catch (err) {
      error(err.response?.data?.message || 'Failed to save settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestSmtp = async () => {
    const hasSmtpFields = smtpHost.trim() && smtpUser.trim() && (smtpPass.trim() || user?.smtpSettings?.hasPass);
    const hasBrevoKey = brevoApiKey.trim() || user?.hasBrevoApiKey;
    if (!hasSmtpFields && !hasBrevoKey) {
      warning('Please enter SMTP Host, Username, and Password/App Password (or a Brevo API key) before testing.');
      return;
    }

    setIsTesting(true);
    try {
      const res = await api.post('/auth/test-smtp', {
        host: smtpHost,
        port: Number(smtpPort),
        user: smtpUser,
        pass: smtpPass,
        brevoApiKey: brevoApiKey.trim() ? brevoApiKey.trim() : undefined
      });
      success(res.data?.message || 'Mail connection verified successfully!');
    } catch (err) {
      error(err.response?.data?.message || 'SMTP connection failed. Check host, port and credentials.');
    } finally {
      setIsTesting(false);
    }
  };

  const handleCheckDomainHealth = async () => {
    const target = domainToCheck.trim() || fromEmail.trim() || user?.email || '';
    if (!target) {
      warning('Enter a domain name or From Email address to inspect SPF, DKIM, and DMARC.');
      return;
    }
    setCheckingDomain(true);
    try {
      const res = await verificationService.checkDomainHealth(target, dkimSelector.trim());
      setDomainHealth(res);
    } catch (err) {
      error(err.response?.data?.message || 'Failed to inspect DNS authentication records.');
    } finally {
      setCheckingDomain(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
          Platform, SMTP & Authentication Settings
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          Configure encrypted sender credentials, IMAP reply tracking, Brevo keys, and inspect DNS domain authentication.
        </p>
      </div>

      <form onSubmit={handleSaveSettings} className="space-y-6">
        {/* Profile Card */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-card space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
            <User className="w-4 h-4 text-brand-600" />
            <span>Account Profile</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company / Team</label>
              <input
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>
          </div>
        </div>

        {/* Email Delivery Provider / SMTP Card */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-card space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Server className="w-4 h-4 text-accent-600" />
              <span>Email Provider (Gmail / Brevo / Custom SMTP)</span>
            </div>
            <button
              type="button"
              onClick={handleTestSmtp}
              disabled={isTesting}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              {isTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5 text-accent-600" />}
              <span>Test SMTP Connection</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">SMTP Host</label>
              <input
                type="text"
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                placeholder="smtp.gmail.com or smtp-relay.brevo.com"
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Port</label>
              <input
                type="number"
                value={smtpPort}
                onChange={(e) => setSmtpPort(e.target.value)}
                placeholder="587"
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">SMTP Username / Login</label>
              <input
                type="text"
                value={smtpUser}
                onChange={(e) => setSmtpUser(e.target.value)}
                placeholder="sender@gmail.com or SMTP login"
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                SMTP Password / App Password{' '}
                {user?.smtpSettings?.hasPass && (
                  <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                    Saved & Encrypted
                  </span>
                )}
              </label>
              <input
                type="password"
                value={smtpPass}
                onChange={(e) => setSmtpPass(e.target.value)}
                placeholder={user?.smtpSettings?.hasPass ? 'Leave blank to keep existing password' : 'Enter SMTP password / app password'}
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Default From Email</label>
              <input
                type="email"
                value={fromEmail}
                onChange={(e) => setFromEmail(e.target.value)}
                placeholder="sender@yourdomain.com"
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Default From Name</label>
              <input
                type="text"
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                placeholder="MailFlow Platform"
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Brevo API Key (Optional){' '}
              {user?.hasBrevoApiKey && (
                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                  Saved & Encrypted
                </span>
              )}
            </label>
            <div className="relative">
              <Key className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={brevoApiKey}
                onChange={(e) => setBrevoApiKey(e.target.value)}
                placeholder={user?.hasBrevoApiKey ? 'Leave blank to keep saved Brevo API key' : 'xkeysib-...'}
                className="w-full pl-9 pr-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-mono"
              />
            </div>
          </div>
        </div>

        {/* IMAP Reply Tracking Config Card */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-card space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
            <Inbox className="w-4 h-4 text-brand-600" />
            <span>IMAP Reply Monitoring Settings (Optional Override)</span>
          </div>
          <p className="text-xs text-slate-500">
            By default, Gmail accounts automatically sync replies using your SMTP credentials via <code>imap.gmail.com:993</code>. Configure custom IMAP details below if your reply inbox uses another host.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">IMAP Host</label>
              <input
                type="text"
                value={imapHost}
                onChange={(e) => setImapHost(e.target.value)}
                placeholder="imap.gmail.com"
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">IMAP Port</label>
              <input
                type="number"
                value={imapPort}
                onChange={(e) => setImapPort(e.target.value)}
                placeholder="993"
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">IMAP Username</label>
              <input
                type="text"
                value={imapUser}
                onChange={(e) => setImapUser(e.target.value)}
                placeholder="Leave blank to inherit SMTP user"
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                IMAP Password{' '}
                {user?.imapSettings?.hasPass && (
                  <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                    Saved & Encrypted
                  </span>
                )}
              </label>
              <input
                type="password"
                value={imapPass}
                onChange={(e) => setImapPass(e.target.value)}
                placeholder="Leave blank to inherit SMTP password"
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-mono"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3">
          <button
            type="submit"
            disabled={isSaving}
            className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-brand-600 to-accent-600 hover:from-brand-700 hover:to-accent-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-md shadow-brand-500/25 transition-all disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>Save Encrypted Settings</span>
          </button>
        </div>
      </form>

      {/* Sender Domain Authentication Health Checker (SPF / DKIM / DMARC) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-card space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Sender Domain Authentication Health (SPF, DKIM, DMARC)</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={domainToCheck}
            onChange={(e) => setDomainToCheck(e.target.value)}
            placeholder="yourdomain.com"
            className="px-3.5 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-mono"
          />
          <input
            type="text"
            value={dkimSelector}
            onChange={(e) => setDkimSelector(e.target.value)}
            placeholder="DKIM selector (optional, e.g. google)"
            className="px-3.5 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-mono"
          />
          <button
            type="button"
            onClick={handleCheckDomainHealth}
            disabled={checkingDomain}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            {checkingDomain ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            <span>Check DNS Auth Records</span>
          </button>
        </div>

        {domainHealth && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-900">
                Domain: <code className="text-brand-700">{domainHealth.domain}</code>
              </span>
              <span className={`px-2.5 py-0.5 rounded-full font-bold text-[11px] ${domainHealth.authenticated ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                Health Score: {domainHealth.overallScore}/100
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-3 bg-white rounded-xl border border-slate-200">
                <div className="font-bold text-slate-700">SPF Record</div>
                <div className={`text-[11px] font-semibold mt-0.5 ${domainHealth.spf?.status === 'valid' ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {domainHealth.spf?.found ? domainHealth.spf.status.toUpperCase() : 'MISSING'}
                </div>
                {domainHealth.spf?.record && (
                  <div className="text-[10px] font-mono text-slate-500 mt-1 break-all">{domainHealth.spf.record}</div>
                )}
              </div>

              <div className="p-3 bg-white rounded-xl border border-slate-200">
                <div className="font-bold text-slate-700">DKIM Record</div>
                <div className={`text-[11px] font-semibold mt-0.5 ${domainHealth.dkim?.found ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {domainHealth.dkim?.found ? `FOUND (${domainHealth.dkim.selector})` : 'NOT DETECTED'}
                </div>
              </div>

              <div className="p-3 bg-white rounded-xl border border-slate-200">
                <div className="font-bold text-slate-700">DMARC Policy</div>
                <div className={`text-[11px] font-semibold mt-0.5 ${domainHealth.dmarc?.found ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {domainHealth.dmarc?.found ? `p=${domainHealth.dmarc.policy}` : 'MISSING'}
                </div>
                {domainHealth.dmarc?.record && (
                  <div className="text-[10px] font-mono text-slate-500 mt-1 break-all">{domainHealth.dmarc.record}</div>
                )}
              </div>
            </div>

            {domainHealth.recommendations?.length > 0 && (
              <div className="space-y-1 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3">
                <div className="font-bold flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                  <span>Recommendations:</span>
                </div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {domainHealth.recommendations.map((rec, i) => (
                    <li key={i}>{rec}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default SettingsPage;
