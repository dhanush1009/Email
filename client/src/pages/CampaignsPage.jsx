import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Send,
  Plus,
  Search,
  Filter,
  Play,
  Pause,
  Trash2,
  Edit2,
  BarChart3,
  Copy,
  Clock,
  CheckCircle2,
  AlertCircle,
  MoreVertical,
  ExternalLink
} from 'lucide-react';
import { campaignService } from '../services/campaignService';
import { analyticsService } from '../services/analyticsService';
import { useNotification } from '../context/NotificationContext';
import { formatDate, formatNumber, formatPercent, getStatusBadgeClass } from '../utils/formatters';

const CampaignsPage = () => {
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [systemHealth, setSystemHealth] = useState(null);

  const { success, error } = useNotification();
  const navigate = useNavigate();

  const loadCampaigns = async () => {
    setLoading(true);
    try {
      const [res, healthRes] = await Promise.all([
        campaignService.getCampaigns({
          search,
          status: statusFilter !== 'all' ? statusFilter : undefined
        }),
        analyticsService.getSystemHealth().catch(() => null)
      ]);
      if (healthRes) setSystemHealth(healthRes);
      setCampaigns(res.campaigns || []);
    } catch (err) {
      console.error('[Campaigns] Failed to load campaigns:', err);
      error(err.response?.data?.message || 'Failed to load campaigns.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadCampaigns();
    }, search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [statusFilter, search]);

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this campaign?')) return;
    try {
      await campaignService.deleteCampaign(id);
      success('Campaign deleted.');
      loadCampaigns();
    } catch (err) {
      error('Failed to delete campaign.');
    }
  };

  const handlePauseResume = async (campaign) => {
    const id = campaign._id || campaign.id;
    try {
      if (campaign.status === 'sending' || campaign.status === 'processing') {
        await campaignService.pauseCampaign(id);
        success('Campaign sending paused.');
      } else {
        await campaignService.resumeCampaign(id);
        success('Campaign sending resumed.');
      }
      loadCampaigns();
    } catch (err) {
      console.error('[Campaigns] State change failed:', err.response?.data || err);
      error(err.response?.data?.message || 'Failed to change campaign state.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Email Campaigns
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Build, review, schedule, and track all your bulk outreach campaigns.
          </p>
        </div>

        <Link
          to="/campaigns/new"
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-accent-600 hover:from-brand-700 hover:to-accent-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-md shadow-brand-500/25 transition-all self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>New Campaign</span>
        </Link>
      </div>

      {systemHealth?.redis?.mode === 'degraded-paused' && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Email Queue Paused — Redis Disconnected on Backend</p>
            <p className="mt-0.5 leading-relaxed">
              Campaign sending is currently paused because Redis is offline or over its request quota on the backend. Configure a fresh <code>REDIS_URL</code> or set <code>ALLOW_IN_MEMORY_QUEUE_FALLBACK=true</code> in your backend environment variables.
            </p>
          </div>
        </div>
      )}

      {/* Filter / Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-card flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search campaigns by name or subject..."
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 text-slate-900"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <span className="text-xs font-semibold text-slate-500 shrink-0">Status:</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 text-slate-700"
          >
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="processing">Processing</option>
            <option value="completed">Completed</option>
            <option value="paused">Paused</option>
            <option value="failed">Failed</option>
          </select>
        </div>
      </div>

      {/* Campaigns Grid / List */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 border-b border-slate-100 text-slate-400 uppercase font-semibold text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-5">Campaign Info</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Recipients</th>
                <th className="py-3 px-4">Delivered</th>
                <th className="py-3 px-4">Open Rate</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {campaigns.length > 0 ? (
                campaigns.map((camp) => {
                  const id = camp._id || camp.id;
                  const delRate = camp.totalRecipients
                    ? ((camp.deliveredCount || 0) / camp.totalRecipients) * 100
                    : 0;
                  const openRate = camp.deliveredCount
                    ? ((camp.openedCount || 0) / camp.deliveredCount) * 100
                    : 0;

                  return (
                    <tr key={id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="font-bold text-slate-900 text-sm">{camp.name}</div>
                        <div className="text-[11px] text-slate-400 truncate max-w-sm mt-0.5">
                          {camp.subject}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${getStatusBadgeClass(
                            camp.status
                          )}`}
                        >
                          {camp.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-800 font-semibold">
                        {formatNumber(camp.totalRecipients || 0)}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-semibold text-slate-900">
                          {formatPercent(delRate)}
                        </span>
                        <span className="text-[10px] text-slate-400 ml-1">
                          ({formatNumber(camp.deliveredCount || 0)})
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-semibold text-slate-900">
                          {formatPercent(openRate)}
                        </span>
                        <span className="text-[10px] text-slate-400 ml-1">
                          ({formatNumber(camp.openedCount || 0)})
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-400">
                        {camp.scheduledAt ? (
                          <div className="flex items-center gap-1 text-purple-700">
                            <Clock className="w-3 h-3" />
                            <span>{formatDate(camp.scheduledAt, { includeTime: true })}</span>
                          </div>
                        ) : (
                          formatDate(camp.sentAt || camp.createdAt, { includeTime: true })
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link
                            to={`/analytics?campaignId=${id}`}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-slate-100 transition-colors"
                            title="Analytics"
                          >
                            <BarChart3 className="w-4 h-4" />
                          </Link>

                          {(camp.status === 'sending' || camp.status === 'processing' || camp.status === 'paused') && (
                            <button
                              onClick={() => handlePauseResume(camp)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 transition-colors"
                              title={camp.status === 'paused' ? 'Resume Campaign' : 'Pause Campaign'}
                            >
                              {camp.status === 'paused' ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                            </button>
                          )}

                          {(camp.status === 'draft' || camp.status === 'scheduled') && (
                            <Link
                              to={`/campaigns/new?id=${id}`}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-slate-100 transition-colors"
                              title="Edit"
                            >
                              <Edit2 className="w-4 h-4" />
                            </Link>
                          )}

                          <button
                            onClick={() => handleDelete(id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Send className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <span>No campaigns found matching filter. Create one to get started!</span>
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

export default CampaignsPage;
