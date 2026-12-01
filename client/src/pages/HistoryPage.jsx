import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  History,
  Send,
  RotateCw,
  CheckCircle2,
  AlertCircle,
  BarChart3,
  Search,
  Filter,
  ShieldCheck
} from 'lucide-react';
import { campaignService } from '../services/campaignService';
import { useNotification } from '../context/NotificationContext';
import { formatDate, formatNumber, formatPercent, getStatusBadgeClass } from '../utils/formatters';

const HistoryPage = () => {
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [resendingId, setResendingId] = useState(null);

  const { success, error } = useNotification();

  const loadHistory = async () => {
    setLoading(true);
    try {
      const res = await campaignService.getCampaigns();
      const historical = (res.campaigns || []).filter((c) =>
        ['completed', 'failed', 'cancelled', 'paused'].includes(c.status)
      );
      setCampaigns(historical);
    } catch (err) {
      error(err.response?.data?.message || 'Failed to load campaign history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  // Resend with Duplicate-Send Protection (Requirement 12)
  const handleResendFailed = async (id, name) => {
    if (!window.confirm(`Resend only to failed/unreached recipients for "${name}"? MailFlow duplicate protection prevents resending to already delivered contacts.`)) return;

    setResendingId(id);
    try {
      await campaignService.resendFailed(id);
      success('Resend job queued safely! Duplicate send prevention ensured.');
      loadHistory();
    } catch (err) {
      error(err.response?.data?.message || 'Failed to resend campaign.');
    } finally {
      setResendingId(null);
    }
  };

  const filtered = campaigns.filter(c =>
    !search ||
    (c.name || '').toLowerCase().includes(search.toLowerCase()) ||
    (c.subject || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
            <span>Campaign History</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
              Archived
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Historical overview of sent campaigns with safe retry and duplicate-send protection.
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-white border border-slate-200 px-3 py-1.5 rounded-xl shadow-sm">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Duplicate Prevention Active</span>
        </div>
      </div>

      {/* Table Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-card overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search historical campaigns..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 text-slate-900"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 border-b border-slate-100 text-slate-400 uppercase font-semibold text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-5">Campaign Name</th>
                <th className="py-3 px-4">Created Date</th>
                <th className="py-3 px-4">Sent Date</th>
                <th className="py-3 px-4">Recipients</th>
                <th className="py-3 px-4">Delivered</th>
                <th className="py-3 px-4">Failed Count</th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filtered.length > 0 ? (
                filtered.map((camp) => {
                  const id = camp._id || camp.id;
                  const failedCount = camp.failedCount || 0;

                  return (
                    <tr key={id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="font-bold text-slate-900">{camp.name}</div>
                        <div className="text-[11px] text-slate-400 truncate max-w-xs">{camp.subject}</div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">
                        {formatDate(camp.createdAt)}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">
                        {formatDate(camp.sentAt || camp.updatedAt, { includeTime: true })}
                      </td>
                      <td className="py-3.5 px-4 text-slate-900 font-bold">
                        {formatNumber(camp.totalRecipients || 0)}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-semibold text-emerald-700">
                          {formatNumber(camp.deliveredCount || 0)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        {failedCount > 0 ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            {failedCount} failed
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Link
                            to={`/analytics?campaignId=${id}`}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-brand-50 text-slate-700 hover:text-brand-700 font-semibold text-[11px] transition-colors"
                          >
                            Details
                          </Link>

                          {failedCount > 0 && (
                            <button
                              onClick={() => handleResendFailed(id, camp.name)}
                              disabled={resendingId === id}
                              className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-[11px] flex items-center gap-1 transition-colors"
                              title="Resend to failed recipients only"
                            >
                              <RotateCw className={`w-3 h-3 ${resendingId === id ? 'animate-spin' : ''}`} />
                              <span>Resend Failed</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <History className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <span>No historical completed campaigns found.</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default HistoryPage;
