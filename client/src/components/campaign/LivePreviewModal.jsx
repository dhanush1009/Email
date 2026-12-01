import React, { useState } from 'react';
import Modal from '../common/Modal';
import { Smartphone, Monitor, UserCheck, Eye, Sparkles } from 'lucide-react';
import { replaceVariables } from '../../utils/personalization';
import { sanitizeHtml } from '../../utils/sanitizeHtml';

/**
 * Live Preview Modal with Desktop and Mobile views
 * Allows selecting real contacts to preview live personalizations!
 */
const LivePreviewModal = ({ isOpen, onClose, campaign, contacts = [] }) => {
  const [device, setDevice] = useState('desktop'); // 'desktop' | 'mobile'
  const [selectedContactIndex, setSelectedContactIndex] = useState(0);

  // Fallback preview sample contact if contacts array is empty
  const defaultSampleContacts = [
    {
      firstName: 'Arun',
      lastName: 'Patel',
      companyName: 'ABC Technologies',
      email: 'arun@abctech.io',
      jobTitle: 'Senior Platform Lead',
      city: 'Bangalore',
      unsubscribeUrl: 'https://mailflow.app/unsub/demo-token-1'
    },
    {
      firstName: 'Priya',
      lastName: 'Sharma',
      companyName: 'XYZ Solutions',
      email: 'priya.sharma@xyzsolutions.com',
      jobTitle: 'Director of Engineering',
      city: 'Mumbai',
      unsubscribeUrl: 'https://mailflow.app/unsub/demo-token-2'
    },
    {
      firstName: 'Michael',
      lastName: 'Chen',
      companyName: 'Apex Cloud Ventures',
      email: 'm.chen@apexcloud.co',
      jobTitle: 'Chief Technology Officer',
      city: 'San Francisco',
      unsubscribeUrl: 'https://mailflow.app/unsub/demo-token-3'
    }
  ];

  const previewContacts = contacts.length > 0 ? contacts : defaultSampleContacts;
  const currentContact = previewContacts[selectedContactIndex] || previewContacts[0];

  const fallbackGlobals = {
    senderName: campaign?.senderName || 'MailFlow Team',
    senderEmail: campaign?.senderEmail || 'notifications@mailflow.app'
  };

  const renderedSubject = replaceVariables(campaign?.subject || '', currentContact, fallbackGlobals);
  const rawBody = campaign?.body || '';
  const isHtml = /<\/?(?:p|div|span|br|a|img|table|tr|td|th|h[1-6]|ul|ol|li|strong|em|html|body)\b[^>]*>/i.test(rawBody);
  const renderedBody = replaceVariables(rawBody, currentContact, fallbackGlobals, { escapeValues: isHtml });
  const sanitizedRenderedBody = isHtml ? sanitizeHtml(renderedBody) : renderedBody;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Live Personalized Email Preview"
      subtitle="See how each recipient sees your personalized subject and HTML email body"
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Controls Bar: Contact Picker + Device Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
          {/* Recipient Selector */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-brand-600" />
              Preview as:
            </span>
            <select
              value={selectedContactIndex}
              onChange={(e) => setSelectedContactIndex(Number(e.target.value))}
              className="text-xs font-medium bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-brand-500/20 text-slate-800"
            >
              {previewContacts.slice(0, 30).map((contact, idx) => (
                <option key={contact.email || idx} value={idx}>
                  {contact.firstName ? `${contact.firstName} ${contact.lastName || ''}` : contact.email} — {contact.companyName || contact.company || 'Direct'}
                </option>
              ))}
            </select>
          </div>

          {/* Device Toggle */}
          <div className="flex items-center bg-slate-200/80 p-0.5 rounded-lg border border-slate-300/50">
            <button
              onClick={() => setDevice('desktop')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-all ${
                device === 'desktop'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Desktop</span>
            </button>
            <button
              onClick={() => setDevice('mobile')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-all ${
                device === 'mobile'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Mobile</span>
            </button>
          </div>
        </div>

        {/* Mock Email Client Window */}
        <div className="border border-slate-300 rounded-2xl overflow-hidden shadow-md bg-white">
          {/* Email Headers View */}
          <div className="p-4 bg-slate-50/80 border-b border-slate-200 text-xs space-y-1.5">
            <div className="flex items-baseline">
              <span className="w-16 text-slate-400 font-semibold uppercase">Subject:</span>
              <span className="font-bold text-slate-900 text-sm">{renderedSubject || '(No subject provided)'}</span>
            </div>
            <div className="flex items-baseline">
              <span className="w-16 text-slate-400 font-semibold uppercase">From:</span>
              <span className="text-slate-700">
                {campaign?.senderName || 'MailFlow'} &lt;{campaign?.senderEmail || 'notifications@mailflow.app'}&gt;
              </span>
            </div>
            <div className="flex items-baseline">
              <span className="w-16 text-slate-400 font-semibold uppercase">To:</span>
              <span className="text-slate-700 font-medium">
                {currentContact.firstName} {currentContact.lastName} &lt;{currentContact.email}&gt;
              </span>
            </div>
          </div>

          {/* Render Frame */}
          <div className="bg-slate-100/60 p-4 sm:p-6 flex justify-center min-h-[420px]">
            <div
              className={`bg-white rounded-xl shadow-sm border border-slate-200 transition-all duration-300 overflow-hidden ${
                device === 'mobile'
                  ? 'w-[375px] max-w-full min-h-[500px]'
                  : 'w-full max-w-[650px]'
              }`}
            >
              {isHtml ? (
                <div
                  className="p-5 overflow-auto max-h-[550px]"
                  dangerouslySetInnerHTML={{ __html: sanitizedRenderedBody || '<p style="color:#94a3b8">Email content will appear here...</p>' }}
                />
              ) : (
                <div className="p-6 font-sans text-slate-800 text-[15px] leading-relaxed whitespace-pre-wrap max-h-[550px] overflow-auto">
                  {renderedBody || <p className="text-slate-400 italic">Email content will appear here...</p>}
                  <div className="mt-8 pt-4 border-t border-slate-200 text-xs text-slate-400">
                    Sent with MailFlow &bull; <span className="underline text-slate-500 cursor-pointer">Unsubscribe</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Live Personalization Summary Box */}
        <div className="p-3 bg-brand-50/60 rounded-xl border border-brand-100 flex items-center justify-between text-xs text-brand-800">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-brand-600 shrink-0" />
            <span>
              Dynamic values rendered for: <strong>{currentContact.firstName || 'Candidate'}</strong> ({currentContact.companyName || 'Company'})
            </span>
          </div>
          <button
            onClick={onClose}
            className="px-3 py-1 rounded-lg bg-brand-600 text-white font-medium hover:bg-brand-700 transition-colors"
          >
            Done Previewing
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default LivePreviewModal;
