import React, { useState } from 'react';
import Modal from '../common/Modal';
import { Send, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { campaignService } from '../../services/campaignService';
import { useNotification } from '../../context/NotificationContext';
import { isValidEmail } from '../../utils/validators';

const TestEmailModal = ({ isOpen, onClose, campaign, defaultRecipient = '' }) => {
  const [recipient, setRecipient] = useState(defaultRecipient || '');
  const [loading, setLoading] = useState(false);
  const { success, error } = useNotification();

  const handleSendTest = async (e) => {
    e.preventDefault();
    if (!recipient.trim() || !isValidEmail(recipient)) {
      error('Please enter a valid test recipient email address.');
      return;
    }

    setLoading(true);
    try {
      await campaignService.sendTestEmail(campaign, recipient.trim());
      success(`Test email dispatched successfully to ${recipient.trim()}! Check your inbox.`);
      onClose();
    } catch (err) {
      error(err.response?.data?.message || 'Failed to dispatch test email. Please check SMTP settings.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Send Test Email"
      subtitle="Deliver a test version of this campaign with rendered variables to verify layout and spam score"
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSendTest} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Test Recipient Email
          </label>
          <input
            type="email"
            required
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder="you@company.com"
            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
          />
          <p className="text-[11px] text-slate-400 mt-1">
            Test will be delivered using your configured SMTP / Brevo provider.
          </p>
        </div>

        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-600">
          <p className="font-semibold text-slate-800 mb-1">Testing with sample data:</p>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
            <li>FirstName: Arun (or fallback)</li>
            <li>CompanyName: ABC Technologies</li>
            <li>Unsubscribe link: MailFlow test link</li>
          </ul>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-xl shadow-md shadow-brand-500/20 flex items-center gap-1.5 transition-all disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Sending...</span>
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                <span>Send Test</span>
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default TestEmailModal;
