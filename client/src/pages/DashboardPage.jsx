import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Send,
  CheckCircle2,
  Clock,
  XCircle,
  Eye,
  TrendingUp,
  Plus,
  ArrowRight,
  Filter,
  RefreshCw,
  Sparkles,
  MailCheck,
  Calendar,
  Building2,
  Video,
  Copy,
  HelpCircle,
  Mail,
  FolderKanban
} from 'lucide-react';
import StatCard from '../components/common/StatCard';
import { analyticsService } from '../services/analyticsService';
import { useNotification } from '../context/NotificationContext';
import { formatDate, formatNumber, formatPercent, getStatusBadgeClass } from '../utils/formatters';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend
} from 'recharts';

const DashboardPage = () => {
  const [dateRange, setDateRange] = useState('30d'); // 7d | 30d | 90d | all
  const [stats, setStats] = useState(null);
  const [recentCampaigns, setRecentCampaigns] = useState([]);
  const [activityChartData, setActivityChartData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const { error: toastError } = useNotification();

  const fetchDashboardData = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await analyticsService.getDashboardStats({ range: dateRange });
      setStats(res.stats);
      setRecentCampaigns(res.recentCampaigns || []);
      setActivityChartData(res.activityChart || []);
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to load dashboard metrics.';
      setLoadError(msg);
      toastError(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [dateRange]);

  const openedCount = stats?.emailsOpened || 0;
  const deliveredUnopened = Math.max(0, (stats?.emailsDelivered || 0) - openedCount);
  const pendingCount = Math.max(0, (stats?.emailsSent || 0) - (stats?.emailsDelivered || 0) - (stats?.emailsFailed || 0));
  const pieData = stats
    ? [
        { name: 'Opened', value: openedCount, color: '#4f46e5' },
        { name: 'Delivered (Unopened)', value: deliveredUnopened, color: '#10b981' },
        { name: 'Pending / Queued', value: pendingCount, color: '#6366f1' },
        { name: 'Failed / Bounced', value: stats.emailsFailed || 0, color: '#f43f5e' }
      ].filter((d) => d.value > 0)
    : [];

  return (
    <div className="space-y-6">
      {/* Top Banner / Welcome & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
            <span>Campaign Dashboard</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-brand-50 text-brand-700 border border-brand-200">
              Live
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Real-time delivery statistics, personalization performance, and recent activity.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Date Filter */}
          <div className="flex items-center bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 shadow-sm text-xs">
            <Filter className="w-3.5 h-3.5 text-slate-400 mr-2" />
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value)}
              className="bg-transparent font-medium text-slate-700 focus:outline-none cursor-pointer"
            >
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="90d">Last 90 Days</option>
              <option value="all">All Time</option>
            </select>
          </div>

          <button
            onClick={fetchDashboardData}
            className="p-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 shadow-sm transition-colors"
            title="Refresh statistics"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-brand-600' : ''}`} />
          </button>

          <Link
            to="/campaigns/new"
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-accent-600 hover:from-brand-700 hover:to-accent-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-md shadow-brand-500/25 transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>New Campaign</span>
          </Link>
        </div>
      </div>

      {/* Requirement 5: Email Categories & Verification Statistics (7 Cards) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderKanban className="w-4 h-4 text-brand-600" />
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-800">
              Email Category & Verification Breakdown
            </h2>
          </div>
          <Link
            to="/contacts"
            className="text-xs font-semibold text-brand-600 hover:text-brand-700 flex items-center gap-1 transition-colors"
          >
            <span>View All in Contacts</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-3">
          <StatCard
            title="Total Emails"
            value={formatNumber(stats?.totalEmails ?? stats?.totalContacts ?? 0)}
            icon={Mail}
            color="brand"
            subtitle="All categories combined"
          />
          <StatCard
            title="Real Estate"
            value={formatNumber(stats?.realEstateEmails || 0)}
            icon={Building2}
            color="purple"
            subtitle="Real Estate list"
          />
          <StatCard
            title="Video Editing"
            value={formatNumber(stats?.videoEditingEmails || 0)}
            icon={Video}
            color="indigo"
            subtitle="Video Editing list"
          />
          <StatCard
            title="Valid Emails"
            value={formatNumber(stats?.validEmails || 0)}
            icon={CheckCircle2}
            color="emerald"
            subtitle="Deliverable mailboxes"
          />
          <StatCard
            title="Invalid Emails"
            value={formatNumber(stats?.invalidEmails || 0)}
            icon={XCircle}
            color="rose"
            subtitle="Non-existent / dead MX"
          />
          <StatCard
            title="Duplicate Emails"
            value={formatNumber(stats?.duplicateEmails || 0)}
            icon={Copy}
            color="amber"
            subtitle="Duplicates excluded"
          />
          <StatCard
            title="Pending Verify"
            value={formatNumber(stats?.pendingVerification || 0)}
            icon={HelpCircle}
            color="slate"
            subtitle="Unverified / unknown"
          />
        </div>
      </div>

      {/* Primary KPI Grid (Campaign & Delivery Performance) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Contacts"
          value={formatNumber(stats?.totalContacts || 0)}
          icon={Users}
          color="brand"
          subtitle="Audience in database"
        />
        <StatCard
          title="Total Campaigns"
          value={formatNumber(stats?.totalCampaigns || 0)}
          icon={Send}
          color="purple"
          subtitle="All drafted & sent"
        />
        <StatCard
          title="Emails Sent"
          value={formatNumber(stats?.emailsSent || 0)}
          icon={MailCheck}
          color="blue"
          subtitle="Dispatched via SMTP"
        />
        <StatCard
          title="Delivered Rate"
          value={formatPercent(stats?.deliveryRate || 0)}
          icon={CheckCircle2}
          color="emerald"
          subtitle={`${formatNumber(stats?.emailsDelivered || 0)} confirmed delivered`}
        />
      </div>

      {/* Secondary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          title="Emails Failed / Bounced"
          value={formatNumber(stats?.emailsFailed || 0)}
          icon={XCircle}
          color="rose"
          subtitle="Suppressed from future sends"
        />
        <StatCard
          title="Scheduled Campaigns"
          value={formatNumber(stats?.scheduledCampaigns || 0)}
          icon={Clock}
          color="amber"
          subtitle="Queued in scheduler"
        />
        <StatCard
          title="Email Open Rate"
          value={formatPercent(stats?.openRate || 0)}
          icon={Eye}
          color="purple"
          subtitle={`${formatNumber(stats?.emailsOpened || 0)} opens recorded`}
        />
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Email Activity Over Time */}
        <div className="lg:col-span-2 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-card">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Email Delivery Activity</h3>
              <p className="text-xs text-slate-500">Daily breakdown of sent vs opened emails</p>
            </div>
            <div className="flex items-center gap-3 text-xs font-medium">
              <span className="flex items-center gap-1.5 text-brand-600">
                <span className="w-2.5 h-2.5 rounded-full bg-brand-500"></span> Sent
              </span>
              <span className="flex items-center gap-1.5 text-accent-600">
                <span className="w-2.5 h-2.5 rounded-full bg-accent-500"></span> Opened
              </span>
            </div>
          </div>

          <div className="h-72 w-full">
            {activityChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={activityChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorSent" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="colorOpened" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#a855f7" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#a855f7" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} tickLine={false} />
                  <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderRadius: '12px',
                      boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
                      border: '1px solid #e2e8f0',
                      fontSize: '12px'
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="sent"
                    stroke="#4f46e5"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorSent)"
                  />
                  <Area
                    type="monotone"
                    dataKey="opened"
                    stroke="#9333ea"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#colorOpened)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs">
                <Send className="w-8 h-8 text-slate-300 mb-2" />
                <span>No email activity recorded in selected timeframe</span>
              </div>
            )}
          </div>
        </div>

        {/* Delivery Performance Breakdown */}
        <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-card flex flex-col justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">Delivery Status</h3>
            <p className="text-xs text-slate-500">Distribution across delivery stages</p>
          </div>

          <div className="h-56 w-full flex items-center justify-center my-2">
            {pieData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={80}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="text-center text-slate-400 text-xs">
                <Sparkles className="w-6 h-6 mx-auto mb-1 text-slate-300" />
                <span>No send metrics available yet</span>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>Recipient Deliverability:</span>
            <span className="font-semibold text-slate-900">{formatPercent(stats?.deliveryRate ?? 0)}</span>
          </div>
        </div>
      </div>

      {/* Recent Campaigns Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-card overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">Recent Campaigns</h3>
            <p className="text-xs text-slate-500">Status and recipient engagement for your latest sends</p>
          </div>
          <Link
            to="/campaigns"
            className="text-xs font-semibold text-brand-600 hover:text-brand-700 flex items-center gap-1"
          >
            <span>View all campaigns</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 border-b border-slate-100 text-slate-400 uppercase font-semibold text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-5">Campaign Name</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Recipients</th>
                <th className="py-3 px-4">Delivery Rate</th>
                <th className="py-3 px-4">Open Rate</th>
                <th className="py-3 px-4">Sent Date</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {recentCampaigns.length > 0 ? (
                recentCampaigns.map((camp) => (
                  <tr key={camp._id || camp.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-5">
                      <div className="font-bold text-slate-900">{camp.name}</div>
                      <div className="text-[11px] text-slate-400 truncate max-w-xs">{camp.subject}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${getStatusBadgeClass(camp.status)}`}>
                        {camp.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">
                      {formatNumber(camp.totalRecipients || 0)}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-semibold text-slate-900">
                        {camp.totalRecipients ? formatPercent((camp.deliveredCount / camp.totalRecipients) * 100) : '—'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-semibold text-slate-900">
                        {camp.totalRecipients ? formatPercent((camp.openedCount / camp.totalRecipients) * 100) : '—'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-400">
                      {formatDate(camp.sentAt || camp.createdAt, { includeTime: true })}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <Link
                        to={`/analytics?campaignId=${camp._id || camp.id}`}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-brand-50 text-slate-700 hover:text-brand-700 font-semibold text-[11px] transition-colors"
                      >
                        Analytics
                      </Link>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No campaigns created yet. Click "New Campaign" to launch your first personalized blast!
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

export default DashboardPage;
