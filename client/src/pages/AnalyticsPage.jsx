import React, { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  BarChart3,
  CheckCircle2,
  XCircle,
  Eye,
  MousePointerClick,
  MailCheck,
  Send,
  Filter,
  Search,
  Download,
  ArrowLeft,
  RefreshCw,
  Clock,
  AlertTriangle
} from 'lucide-react';
import StatCard from '../components/common/StatCard';
import { analyticsService } from '../services/analyticsService';
import { campaignService } from '../services/campaignService';
import { useNotification } from '../context/NotificationContext';
import { formatDate, formatNumber, formatPercent } from '../utils/formatters';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';

const AnalyticsPage = () => {
  const [searchParams] = useSearchParams();
  const selectedCampaignId = searchParams.get('campaignId');

  const [campaigns, setCampaigns] = useState([]);
  const [activeCampaignId, setActiveCampaignId] = useState(selectedCampaignId || '');
  const [analytics, setAnalytics] = useState(null);
  const [recipientLogs, setRecipientLogs] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchRecipient, setSearchRecipient] = useState('');
  const [page, setPage] = useState(1);
  const [totalLogs, setTotalLogs] = useState(0);
  const [loading, setLoading] = useState(true);
  const [systemHealth, setSystemHealth] = useState(null);
  const { error } = useNotification();

  // Load campaigns list for campaign dropdown
  useEffect(() => {
    const fetchCampaigns = async () => {
      try {
        const [res, healthRes] = await Promise.all([
          campaignService.getCampaigns(),
          analyticsService.getSystemHealth().catch(() => null)
        ]);
        if (healthRes) setSystemHealth(healthRes);
        const list = res.campaigns || [];
        setCampaigns(list);
        if (!activeCampaignId && list.length > 0) {
          setActiveCampaignId(list[0]._id || list[0].id);
        }
      } catch (err) {
        console.error('[Analytics] Failed to load campaigns:', err);
        error(err.response?.data?.message || 'Failed to load campaigns.');
      }
    };
    fetchCampaigns();
  }, []);

  const loadCampaignAnalytics = async (targetPage = page) => {
    if (!activeCampaignId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [analyticsRes, logsRes] = await Promise.all([
        analyticsService.getCampaignAnalytics(activeCampaignId),
        analyticsService.getRecipientLogs(activeCampaignId, {
          status: statusFilter !== 'all' ? statusFilter : undefined,
          search: searchRecipient,
          page: targetPage,
          limit: 25
        })
      ]);
      setAnalytics(analyticsRes);
      setRecipientLogs(logsRes.logs || []);
      setTotalLogs(logsRes.total || 0);
    } catch (err) {
      console.error('[Analytics] Failed to load campaign analytics:', err);
      error(err.response?.data?.message || 'Failed to load campaign analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!activeCampaignId) {
      if (campaigns.length === 0) setLoading(false);
      return;
    }
    const timer = setTimeout(() => {
      loadCampaignAnalytics(page);
    }, searchRecipient ? 250 : 0);
    return () => clearTimeout(timer);
  }, [activeCampaignId, statusFilter, searchRecipient, page]);

  const stats = analytics?.stats;
  const currentCampaign = analytics?.campaign || campaigns.find(c => (c._id || c.id) === activeCampaignId);

  useEffect(() => {
    if (!activeCampaignId) return;
    if ((stats?.pending || 0) > 0 || currentCampaign?.status === 'processing') {
      const poll = setInterval(() => {
        loadCampaignAnalytics(page);
      }, 5000);
      return () => clearInterval(poll);
    }
  }, [activeCampaignId, stats?.pending, currentCampaign?.status, page]);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
            <span>Campaign Analytics</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-brand-50 text-brand-700 border border-brand-200">
              Verified Metrics
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Audited delivery statuses, tracking pixel engagement, and recipient logs.
          </p>
        </div>

        {/* Campaign Selector Dropdown */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <select
            value={activeCampaignId}
            onChange={(e) => {
              setPage(1);
              setActiveCampaignId(e.target.value);
            }}
            className="px-3.5 py-2 text-xs sm:text-sm font-semibold bg-white border border-slate-300 rounded-xl shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500/20 text-slate-800 max-w-xs"
          >
            {campaigns.map((c) => (
              <option key={c._id || c.id} value={c._id || c.id}>
                {c.name} ({c.status})
              </option>
            ))}
          </select>

          <button
            onClick={() => loadCampaignAnalytics(page)}
            className="p-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-slate-900 shadow-sm"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-brand-600' : ''}`} />
          </button>
        </div>
      </div>

      {systemHealth?.redis?.mode === 'degraded-paused' && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Email Queue Paused — Redis Disconnected on Backend</p>
            <p className="mt-0.5 leading-relaxed">
              Your backend reported Redis is offline/quota-exceeded (<code>degraded-paused</code>), so queued emails cannot send right now. Update <code>REDIS_URL</code> or set <code>ALLOW_IN_MEMORY_QUEUE_FALLBACK=true</code> in your backend environment variables and redeploy.
            </p>
          </div>
        </div>
      )}

      {systemHealth?.redis?.mode !== 'degraded-paused' &&
        ((stats?.pending || 0) > 0 || currentCampaign?.status === 'processing') && (
          <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold">
              <Clock className="w-4 h-4 text-blue-600 animate-pulse" />
              <span>
                Sending in progress: {stats?.pending ?? 0} recipient(s) currently queued or connecting to mail server (auto-refreshing every 5s)...
              </span>
            </div>
          </div>
        )}

      {/* KPI Stats Grid (Requirement 11: Clear distinction between sent, accepted, delivered, and opened) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard
          title="Emails Sent"
          value={formatNumber(stats?.sent ?? currentCampaign?.totalRecipients ?? 0)}
          icon={Send}
          color="blue"
          subtitle="Dispatched from MailFlow"
        />
        <StatCard
          title="SMTP Accepted"
          value={formatNumber(stats?.accepted ?? stats?.delivered ?? 0)}
          icon={MailCheck}
          color="brand"
          subtitle="Accepted by mail server"
        />
        <StatCard
          title="Delivered"
          value={formatNumber(stats?.delivered ?? currentCampaign?.deliveredCount ?? 0)}
          icon={CheckCircle2}
          color="emerald"
          subtitle="Confirmed delivered to inbox"
        />
        <StatCard
          title="Opens"
          value={formatNumber(stats?.opened ?? currentCampaign?.openedCount ?? 0)}
          icon={Eye}
          color="purple"
          subtitle={`${formatPercent(stats?.openRate ?? 0)} open rate`}
        />
        <StatCard
          title="Failed / Bounced"
          value={formatNumber(stats?.failed ?? currentCampaign?.failedCount ?? 0)}
          icon={XCircle}
          color="rose"
          subtitle="Delivery errors & bounces"
        />
      </div>

      {/* Analytics Chart */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-card">
        <h3 className="text-base font-bold text-slate-900 mb-1">Performance Funnel</h3>
        <p className="text-xs text-slate-500 mb-4">Volume conversion from queued to opened</p>

        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={[
                { name: 'Sent', count: stats?.sent ?? currentCampaign?.totalRecipients ?? 0 },
                { name: 'Accepted', count: stats?.accepted ?? stats?.delivered ?? 0 },
                { name: 'Delivered', count: stats?.delivered ?? currentCampaign?.deliveredCount ?? 0 },
                { name: 'Opened', count: stats?.opened ?? currentCampaign?.openedCount ?? 0 },
                { name: 'Failed', count: stats?.failed ?? currentCampaign?.failedCount ?? 0 }
              ]}
              margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} />
              <YAxis stroke="#94a3b8" fontSize={12} />
              <Tooltip />
              <Bar dataKey="count" fill="#6366f1" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Recipient-wise Delivery Status Table (Requirement 11) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-card overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Recipient Delivery Logs</h3>
            <p className="text-xs text-slate-500">
              Audit log with timestamps, open detection, and error messages
            </p>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchRecipient}
                onChange={(e) => {
                  setPage(1);
                  setSearchRecipient(e.target.value);
                }}
                placeholder="Search recipient email..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value);
              }}
              className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="delivered">Delivered</option>
              <option value="opened">Opened</option>
              <option value="failed">Failed / Bounced</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 border-b border-slate-100 text-slate-400 uppercase font-semibold text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-5">Recipient</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Opened At</th>
                <th className="py-3 px-4">Sent At</th>
                <th className="py-3 px-5">Delivery Details / Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {recipientLogs.length > 0 ? (
                recipientLogs.map((log) => (
                  <tr key={log._id || log.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-5">
                      <div className="font-bold text-slate-900">{log.recipientName || 'Contact'}</div>
                      <div className="text-[11px] text-slate-500">{log.recipientEmail}</div>
                    </td>
                    <td className="py-3 px-4">
                      {log.status === 'opened' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                          Opened
                        </span>
                      ) : log.status === 'delivered' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Delivered
                        </span>
                      ) : log.status === 'failed' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                          Failed
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                          {log.status || 'Sent'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {log.openedAt ? formatDate(log.openedAt, { includeTime: true }) : '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-400">
                      {formatDate(log.sentAt || log.createdAt, { includeTime: true })}
                    </td>
                    <td className="py-3 px-5">
                      {log.errorMessage ? (
                        <span className="text-rose-600 font-mono text-[11px]">{log.errorMessage}</span>
                      ) : log.status === 'delivered' || log.status === 'opened' || log.status === 'clicked' ? (
                        <span className="text-emerald-700 text-[11px]">
                          250 OK Accepted {log.isBotSuspected ? '• Bot/Scanner Activity Suspected' : log.openCount ? `• ${log.openCount} open(s)` : ''}
                        </span>
                      ) : (
                        <span className="text-slate-400 text-[11px]">
                          Status: {log.status || 'queued'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400 text-xs">
                    No recipient delivery logs recorded for this campaign yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {totalLogs > 25 && (
          <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>
              Showing page {page} of {Math.ceil(totalLogs / 25)} ({formatNumber(totalLogs)} logs)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page * 25 >= totalLogs}
                onClick={() => setPage((p) => p + 1)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AnalyticsPage;
