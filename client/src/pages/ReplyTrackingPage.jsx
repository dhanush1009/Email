import React, { useState, useEffect } from 'react';
import {
  MessageSquareReply,
  MailCheck,
  Clock,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Search,
  Filter,
  Send,
  XCircle,
  Eye,
  MessageCircle,
  Bot,
  UserCheck,
  Calendar,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  AlertTriangle,
  RotateCcw
} from 'lucide-react';
import Modal from '../components/common/Modal';
import StatCard from '../components/common/StatCard';
import { replyService } from '../services/replyService';
import { campaignService } from '../services/campaignService';
import { useNotification } from '../context/NotificationContext';
import { formatDate, formatNumber, formatPercent } from '../utils/formatters';
import { sanitizeHtml } from '../utils/sanitizeHtml';

const ReplyTrackingPage = () => {
  const [stats, setStats] = useState(null);
  const [recipients, setRecipients] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [selectedCampaign, setSelectedCampaign] = useState('all');
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalRecipients, setTotalRecipients] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);

  // Conversation Modal
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [isConversationOpen, setIsConversationOpen] = useState(false);
  const [manualReplyText, setManualReplyText] = useState('');
  const [manualReplySubject, setManualReplySubject] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);

  // Test Simulation Modal
  const [isSimulateOpen, setIsSimulateOpen] = useState(false);
  const [simulatingLog, setSimulatingLog] = useState(null);
  const [simulateText, setSimulateText] = useState('Hi! Yes, I saw your email. I would love to connect for a quick 15-min call this Thursday.');
  const [simulateIsAutoReply, setSimulateIsAutoReply] = useState(false);

  const { success, error, info } = useNotification();

  const loadData = async (targetPage = page) => {
    setLoading(true);
    try {
      const [statsRes, recRes, campRes] = await Promise.all([
        replyService.getStats(),
        replyService.getRecipients({
          status: statusFilter,
          search,
          campaignId: selectedCampaign,
          page: targetPage,
          limit: 25
        }),
        campaignService.getCampaigns()
      ]);
      setStats(statsRes.stats);
      setRecipients(recRes.recipients || []);
      setTotalRecipients(recRes.total || 0);
      setCampaigns(campRes.campaigns || []);
    } catch (err) {
      error(err.response?.data?.message || 'Failed to load reply tracking data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadData(page);
    }, search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [statusFilter, selectedCampaign, search, page]);

  // Sync Mailbox
  const handleSyncMailbox = async () => {
    setIsSyncing(true);
    try {
      const res = await replyService.syncMailbox();
      success(res.message || 'Mailbox scanned successfully!');
      loadData();
    } catch (err) {
      error(err.response?.data?.message || 'Mailbox sync failed. Please check IMAP credentials.');
    } finally {
      setIsSyncing(false);
    }
  };

  // Open Conversation History
  const handleOpenConversation = async (logId) => {
    try {
      const data = await replyService.getConversation(logId);
      setSelectedConversation({ ...data, logId });
      setManualReplySubject(`Re: ${data.campaign?.subject || 'Following Up'}`);
      setManualReplyText('');
      setIsConversationOpen(true);
    } catch (err) {
      error('Failed to load conversation details.');
    }
  };

  // Send Manual Reply
  const handleSendManualReply = async (e) => {
    e.preventDefault();
    if (!manualReplyText.trim()) return;

    setIsSendingReply(true);
    try {
      await replyService.sendManualReply({
        logId: selectedConversation.logId,
        replySubject: manualReplySubject,
        replyBody: manualReplyText
      });
      success('Manual reply dispatched to recipient!');
      setManualReplyText('');
      await handleOpenConversation(selectedConversation.logId);
      loadData();
    } catch (err) {
      error(err.response?.data?.message || 'Failed to dispatch reply.');
    } finally {
      setIsSendingReply(false);
    }
  };

  // Cancel Follow-up
  const handleCancelFollowUp = async (logId, name) => {
    if (!window.confirm(`Cancel all pending automated follow-ups for ${name}?`)) return;
    try {
      await replyService.cancelFollowUp(logId);
      success(`Automated follow-ups cancelled for ${name}.`);
      loadData();
    } catch (err) {
      error('Failed to cancel follow-up.');
    }
  };

  // Open Simulation Modal
  const handleOpenSimulate = (log) => {
    setSimulatingLog(log);
    setSimulateIsAutoReply(false);
    setSimulateText('Hi! Yes, I saw your email. I would love to connect for a quick 15-min call this Thursday.');
    setIsSimulateOpen(true);
  };

  // Submit Simulation
  const handleSubmitSimulation = async () => {
    if (!simulatingLog) return;
    try {
      const res = await replyService.simulateReply({
        logId: simulatingLog._id,
        replyText: simulateText,
        isAutoReply: simulateIsAutoReply,
        subject: simulatingLog.campaignId?.subject || 'Opportunity'
      });
      success(res.message);
      setIsSimulateOpen(false);
      loadData();
    } catch (err) {
      error(err.response?.data?.message || 'Simulation failed.');
    }
  };

  const statusPills = [
    'All',
    'Replied',
    'Waiting for Reply',
    'Follow-up Scheduled',
    'Follow-up Sent',
    'No Reply'
  ];

  const getReplyStatusBadge = (status) => {
    switch (status) {
      case 'Replied':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 ring-emerald-500/10 font-bold';
      case 'Waiting for Reply':
        return 'bg-blue-50 text-blue-700 border-blue-200 ring-blue-500/10';
      case 'Follow-up Scheduled':
        return 'bg-purple-50 text-purple-700 border-purple-200 ring-purple-500/10';
      case 'Follow-up Sent':
        return 'bg-indigo-50 text-indigo-700 border-indigo-200 ring-indigo-500/10';
      case 'No Reply':
        return 'bg-slate-100 text-slate-600 border-slate-200';
      case 'Bounced':
        return 'bg-rose-50 text-rose-700 border-rose-200';
      case 'Blocked':
        return 'bg-rose-100 text-rose-800 border-rose-300 font-bold';
      case 'Unsubscribed':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      default:
        return 'bg-slate-50 text-slate-700 border-slate-200';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
            <span>Reply Monitoring & Follow-ups</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
              Live Mailbox Sync
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Real-time mailbox reply tracking, 48-hour automated follow-ups, and thread history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleSyncMailbox}
            disabled={isSyncing}
            className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:text-slate-900 hover:bg-slate-50 text-xs sm:text-sm font-semibold flex items-center gap-2 shadow-sm transition-all disabled:opacity-60"
            title="Scan connected mailbox for new replies"
          >
            <RefreshCw className={`w-4 h-4 text-brand-600 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Scanning Mailbox...' : 'Sync Mailbox Now'}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards (Requirement 5) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Emails Sent"
          value={formatNumber(stats?.totalSent || 0)}
          icon={Send}
          color="blue"
          subtitle="Campaign recipients delivered"
        />
        <StatCard
          title="Replies Received"
          value={formatNumber(stats?.repliesReceived || 0)}
          icon={MessageSquareReply}
          color="emerald"
          subtitle={`${formatPercent(stats?.replyRate || 0)} reply rate`}
        />
        <StatCard
          title="Waiting for Reply"
          value={formatNumber(stats?.waitingForReplies || 0)}
          icon={Clock}
          color="brand"
          subtitle="Within active monitoring window"
        />
        <StatCard
          title="Follow-ups Sent"
          value={formatNumber(stats?.followUpsSent || 0)}
          icon={CheckCircle2}
          color="purple"
          subtitle={`${formatNumber(stats?.followUpsScheduled || 0)} currently scheduled`}
        />
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-card flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 overflow-x-auto w-full md:w-auto pb-1 md:pb-0">
          {statusPills.map((pill) => (
            <button
              key={pill}
              onClick={() => setStatusFilter(pill)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                statusFilter === pill
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {pill}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          {/* Campaign Selector */}
          <select
            value={selectedCampaign}
            onChange={(e) => setSelectedCampaign(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-none text-slate-700"
          >
            <option value="all">All Campaigns</option>
            {campaigns.map((c) => (
              <option key={c._id || c.id} value={c._id || c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {/* Search */}
          <div className="relative w-full sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search recipient, email, company..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 text-slate-900"
            />
          </div>
        </div>
      </div>

      {/* Recipient-level Reply Table (Requirement 5) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 border-b border-slate-100 text-slate-400 uppercase font-semibold text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-5">Recipient</th>
                <th className="py-3 px-4">Company</th>
                <th className="py-3 px-4">Initial Sent</th>
                <th className="py-3 px-4">Reply Status</th>
                <th className="py-3 px-4">Next Follow-up</th>
                <th className="py-3 px-4">Follow-ups</th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {recipients.length > 0 ? (
                recipients.map((rec) => {
                  const id = rec._id || rec.id;
                  const isReplied = rec.replyStatus === 'Replied';

                  return (
                    <tr key={id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="font-bold text-slate-900">{rec.recipientName || 'Candidate'}</div>
                        <div className="text-[11px] text-slate-400">{rec.recipientEmail}</div>
                        {rec.replySnippet && (
                          <div className="text-[10px] text-emerald-700 bg-emerald-50/70 border border-emerald-100 rounded px-1.5 py-0.5 mt-1 max-w-xs truncate">
                            💬 "{rec.replySnippet}"
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-800">
                        {rec.companyName || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">
                        {formatDate(rec.sentAt || rec.createdAt, { includeTime: true })}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] border ${rec.isBlocked ? 'bg-rose-100 text-rose-800 border-rose-300 font-bold' : getReplyStatusBadge(rec.replyStatus)}`}>
                          {rec.isBlocked ? 'Blocked (550)' : rec.replyStatus}
                        </span>
                        {rec.replyClassification && rec.replyClassification !== 'none' && (
                          <span className="ml-1 inline-flex items-center text-[10px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded capitalize">
                            {rec.replyClassification.replace(/_/g, ' ')}
                          </span>
                        )}
                        {rec.blockedReason && (
                          <div className="text-[10px] text-rose-600 truncate max-w-[140px] mt-0.5" title={rec.blockedReason}>
                            ⚠️ {rec.blockedReason}
                          </div>
                        )}
                        {rec.repliedAt && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {formatDate(rec.repliedAt, { includeTime: true })}
                          </div>
                        )}
                        {rec.isAutoReply && (
                          <span className="ml-1 inline-flex items-center text-[10px] text-amber-700 bg-amber-50 px-1 py-0.2 rounded" title="Auto-reply detected. Follow-up sequence maintained.">
                            OOO Auto
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {isReplied ? (
                          <span className="text-[11px] text-emerald-600 font-semibold flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Stopped (Replied)</span>
                          </span>
                        ) : rec.nextFollowUpDate ? (
                          <div className="flex items-center gap-1 text-purple-700 text-[11px] font-medium">
                            <Clock className="w-3.5 h-3.5" />
                            <span>{formatDate(rec.nextFollowUpDate, { includeTime: true })}</span>
                          </div>
                        ) : rec.replyStatus === 'No Reply' ? (
                          <span className="text-[11px] text-slate-400">Completed (Max reached)</span>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-800">
                        <span className="font-bold">{rec.followUpCount || 0}</span>
                        <span className="text-slate-400 text-[10px]"> sent</span>
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleOpenConversation(id)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-brand-50 text-slate-700 hover:text-brand-700 font-semibold text-[11px] transition-colors"
                            title="View complete email thread & reply"
                          >
                            Thread ({rec.conversationHistory?.length || 1})
                          </button>

                          {!isReplied && rec.nextFollowUpDate && (
                            <button
                              onClick={() => handleCancelFollowUp(id, rec.recipientName)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                              title="Cancel pending follow-ups"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            onClick={() => handleOpenSimulate(rec)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-purple-600 hover:bg-purple-50 transition-colors"
                            title="Simulate Inbound Reply (Test)"
                          >
                            <Bot className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <MessageSquareReply className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <span>No recipient reply records found matching filter.</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {totalRecipients > 25 && (
          <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>
              Page {page} of {Math.ceil(totalRecipients / 25)} ({formatNumber(totalRecipients)} records)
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
                disabled={page * 25 >= totalRecipients}
                onClick={() => setPage((p) => p + 1)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Conversation Thread History Drawer / Modal */}
      <Modal
        isOpen={isConversationOpen}
        onClose={() => setIsConversationOpen(false)}
        title="Email Conversation Thread"
        subtitle={
          selectedConversation?.recipient?.email
            ? `Complete communication history for ${selectedConversation.recipient.name || 'Recipient'} (${selectedConversation.recipient.email})`
            : 'Loading conversation history...'
        }
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          {/* Header Card */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs">
            <div>
              <span className="font-semibold text-slate-800">{selectedConversation?.recipient?.company || 'Organization'}</span>
              <span className="text-slate-400 mx-1.5">&bull;</span>
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${getReplyStatusBadge(selectedConversation?.recipient?.status)}`}>
                {selectedConversation?.recipient?.status}
              </span>
            </div>
            <div className="text-slate-500 text-[11px]">
              Follow-ups: <strong>{selectedConversation?.recipient?.followUpCount || 0}</strong> sent
            </div>
          </div>

          {/* Messages Timeline */}
          <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
            {selectedConversation?.conversationHistory && selectedConversation.conversationHistory.length > 0 ? (
              selectedConversation.conversationHistory.map((msg, idx) => {
                const isOutbound = msg.type === 'outbound_initial' || msg.type === 'outbound_followup' || msg.type === 'manual_reply';
                const isAutoReply = msg.type === 'inbound_autoreply';

                return (
                  <div
                    key={idx}
                    className={`p-4 rounded-2xl border transition-all ${
                      isAutoReply
                        ? 'bg-amber-50/70 border-amber-200 text-amber-950'
                        : isOutbound
                        ? 'bg-white border-slate-200 ml-4 shadow-xs'
                        : 'bg-emerald-50/80 border-emerald-200 mr-4 shadow-xs'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <div className="flex items-center gap-1.5 font-bold">
                        {isAutoReply ? (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                            🤖 Out-of-Office Auto-Reply
                          </span>
                        ) : isOutbound ? (
                          <span className="text-brand-700">
                            {msg.type === 'outbound_followup'
                              ? 'Follow-up Email (Outbound)'
                              : msg.type === 'manual_reply'
                              ? 'Direct Manual Reply (Outbound)'
                              : 'Initial Campaign (Outbound)'}
                          </span>
                        ) : (
                          <span className="text-emerald-800 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Recipient Reply (Inbound)</span>
                          </span>
                        )}
                        <span className="text-slate-400 font-normal">({msg.sender})</span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {formatDate(msg.timestamp, { includeTime: true })}
                      </span>
                    </div>

                    <div className="text-xs font-semibold text-slate-800 mb-1">
                      Subject: {msg.subject}
                    </div>

                    <div
                      className="text-xs text-slate-700 leading-relaxed overflow-x-auto"
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(msg.body || '') }}
                    />
                  </div>
                );
              })
            ) : (
              <div className="p-6 text-center text-xs text-slate-400">
                Initial email sent. Awaiting recipient activity.
              </div>
            )}
          </div>

          {/* Manual Reply Composer */}
          <form onSubmit={handleSendManualReply} className="pt-3 border-t border-slate-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1">
                <Send className="w-3 h-3 text-brand-600" />
                <span>Send Direct Manual Reply</span>
              </span>
              <span className="text-[10px] text-slate-400">Sent via configured mailbox (keeps thread)</span>
            </div>

            <input
              type="text"
              value={manualReplySubject}
              onChange={(e) => setManualReplySubject(e.target.value)}
              className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
              placeholder="Subject..."
            />

            <textarea
              rows={3}
              required
              value={manualReplyText}
              onChange={(e) => setManualReplyText(e.target.value)}
              placeholder="Type your response to continue the conversation..."
              className="w-full p-2.5 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSendingReply || !manualReplyText.trim()}
                className="px-4 py-2 text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-xl shadow-sm flex items-center gap-1.5 transition-all disabled:opacity-50"
              >
                {isSendingReply ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>Send Reply</span>
              </button>
            </div>
          </form>
        </div>
      </Modal>

      {/* Reply Simulator Modal (Test & Verify Cancellation) */}
      <Modal
        isOpen={isSimulateOpen}
        onClose={() => setIsSimulateOpen(false)}
        title="Simulate Inbound Reply"
        subtitle="Test the reply monitoring system and verify that genuine replies automatically stop pending follow-ups."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs">
            <span className="font-semibold text-slate-800">Simulating reply for:</span>
            <div className="text-slate-600 font-bold">{simulatingLog?.recipientName} ({simulatingLog?.recipientEmail})</div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Reply Message Content</label>
            <textarea
              rows={4}
              value={simulateText}
              onChange={(e) => setSimulateText(e.target.value)}
              className="w-full p-2.5 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
          </div>

          <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs font-medium text-slate-800">
            <input
              type="checkbox"
              checked={simulateIsAutoReply}
              onChange={(e) => setSimulateIsAutoReply(e.target.checked)}
              className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <div>
              <div className="font-bold">Out-of-Office / Auto-Reply</div>
              <div className="text-[11px] text-slate-500">
                If checked, system detects this as automated and maintains the follow-up sequence.
              </div>
            </div>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsSimulateOpen(false)}
              className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmitSimulation}
              className="px-4 py-2 text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-xl shadow-sm"
            >
              Simulate Reply
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default ReplyTrackingPage;
