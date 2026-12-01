import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Repeat,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Play,
  Pause,
  ArrowRight,
  ShieldCheck,
  Send,
  Sparkles,
  RefreshCw,
  Plus,
  Trash2,
  Eye,
  Sliders,
  Calendar,
  Layers,
  Inbox,
  HelpCircle
} from 'lucide-react';
import { campaignService } from '../services/campaignService';
import { replyService } from '../services/replyService';
import { useNotification } from '../context/NotificationContext';
import { replaceVariables } from '../utils/personalization';

const DEFAULT_SEQUENCES = [
  {
    stepNumber: 1,
    delayHours: 48,
    subject: 'Following Up – {{originalSubject}}',
    body: 'Hi {{firstName}},\n\nI wanted to follow up on my previous email regarding {{companyName}}.\n\nI would appreciate hearing your thoughts whenever you have a chance.\n\nBest Regards,\n{{senderName}}'
  },
  {
    stepNumber: 2,
    delayHours: 48,
    subject: 'Quick check-in regarding {{companyName}}',
    body: 'Hi {{firstName}},\n\nJust floating this to the top of your inbox in case it got buried. Let me know if you would like more details or if another time works better.\n\nWarmly,\n{{senderName}}'
  }
];

const FollowUpAutomationPage = () => {
  const navigate = useNavigate();
  const { success, error, warning, info } = useNotification();

  const [campaigns, setCampaigns] = useState([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [triggering, setTriggering] = useState(false);

  // Follow-up Configuration State
  const [enabled, setEnabled] = useState(true);
  const [waitHours, setWaitHours] = useState(48);
  const [maxFollowUps, setMaxFollowUps] = useState(2);
  const [isPaused, setIsPaused] = useState(false);
  const [sequences, setSequences] = useState(DEFAULT_SEQUENCES);

  // Preview Modal
  const [previewStep, setPreviewStep] = useState(null);

  // Fetch campaigns
  const fetchCampaigns = async () => {
    try {
      setLoading(true);
      const res = await campaignService.getCampaigns();
      const list = res.campaigns || [];
      setCampaigns(list);

      if (list.length > 0 && !selectedCampaignId) {
        setSelectedCampaignId(list[0]._id);
        loadCampaignConfig(list[0]);
      }
    } catch (err) {
      error(err.response?.data?.message || 'Failed to load campaigns for follow-up configuration.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCampaigns();
  }, []);

  const loadCampaignConfig = (camp) => {
    if (!camp) return;
    const cfg = camp.followUpConfig || {};
    setEnabled(cfg.enabled !== undefined ? cfg.enabled : true);
    setWaitHours(cfg.waitHours || 48);
    setMaxFollowUps(cfg.maxFollowUps || 2);
    setIsPaused(Boolean(cfg.isPaused));
    if (cfg.sequences && cfg.sequences.length > 0) {
      setSequences(cfg.sequences);
    } else {
      setSequences(DEFAULT_SEQUENCES);
    }
  };

  const handleSelectCampaign = (campId) => {
    setSelectedCampaignId(campId);
    const found = campaigns.find((c) => c._id === campId);
    if (found) {
      loadCampaignConfig(found);
    }
  };

  const handleSaveConfig = async () => {
    if (!selectedCampaignId) {
      error('Please select a campaign to configure.');
      return;
    }

    setSaving(true);
    try {
      const followUpConfig = {
        enabled,
        waitHours: Number(waitHours) || 48,
        maxFollowUps: Number(maxFollowUps) || 2,
        isPaused,
        sequences
      };

      await campaignService.updateCampaign(selectedCampaignId, { followUpConfig });
      success('Automated follow-up sequence updated successfully!');

      // Update local state
      setCampaigns((prev) =>
        prev.map((c) =>
          c._id === selectedCampaignId ? { ...c, followUpConfig } : c
        )
      );
    } catch (err) {
      error(err.response?.data?.message || 'Failed to save follow-up configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleTriggerFollowUps = async () => {
    try {
      setTriggering(true);
      info('Running due follow-up checks across your active campaigns...');
      const res = await replyService.triggerFollowUpRun();
      const sentCount = res.result?.sent ?? res.sentCount ?? 0;
      success(`Checked follow-up queues: ${sentCount} follow-up email(s) dispatched!`);
    } catch (err) {
      error(err.response?.data?.message || 'Failed to execute follow-up runner.');
    } finally {
      setTriggering(false);
    }
  };

  const handleUpdateStep = (index, field, value) => {
    setSequences((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const handleAddStep = () => {
    if (sequences.length >= 4) {
      warning('A maximum of 4 automated follow-ups is recommended for deliverability reputation.');
      return;
    }
    const nextStepNum = sequences.length + 1;
    setSequences((prev) => [
      ...prev,
      {
        stepNumber: nextStepNum,
        delayHours: 48,
        subject: `Follow-up #${nextStepNum} regarding {{companyName}}`,
        body: `Hi {{firstName}},\n\nChecking back once more regarding {{companyName}}. Please feel free to reach out when your schedule allows.\n\nBest,\n{{senderName}}`
      }
    ]);
    setMaxFollowUps((prev) => Math.max(prev, nextStepNum));
  };

  const handleRemoveStep = (index) => {
    if (sequences.length <= 1) {
      warning('At least one follow-up step is required in the sequence.');
      return;
    }
    setSequences((prev) => {
      const filtered = prev.filter((_, i) => i !== index);
      return filtered.map((item, idx) => ({ ...item, stepNumber: idx + 1 }));
    });
  };

  const selectedCampaign = campaigns.find((c) => c._id === selectedCampaignId);

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-accent-600 to-brand-600 flex items-center justify-center text-white shadow-md shadow-accent-500/20">
              <Repeat className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Automated Follow-up Sequences
              </h1>
              <p className="text-xs sm:text-sm text-slate-500">
                Multi-step intelligent follow-up automation that auto-stops instantly upon recipient response.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/reply-tracking')}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <Inbox className="w-3.5 h-3.5 text-brand-600" />
            <span>Open Reply Tracking</span>
          </button>

          <button
            type="button"
            disabled={triggering}
            onClick={handleTriggerFollowUps}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-accent-600 text-white text-xs font-semibold hover:from-brand-700 hover:to-accent-700 flex items-center gap-2 shadow-md shadow-brand-500/20 disabled:opacity-60 transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${triggering ? 'animate-spin' : ''}`} />
            <span>{triggering ? 'Checking Due...' : 'Process Due Follow-ups'}</span>
          </button>
        </div>
      </div>

      {/* Visual Sequence Pipeline Flow Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-brand-950 to-slate-900 text-white rounded-2xl p-5 shadow-xl border border-slate-800">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-4 mb-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-brand-400" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Deterministic Sequence Architecture
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              <ShieldCheck className="w-3.5 h-3.5" />
              Auto-Cancels on Genuine Reply
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30">
              <Clock className="w-3.5 h-3.5" />
              Default 48-Hour (2-Day) Cadence
            </span>
          </div>
        </div>

        {/* Step Progression Diagram */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-center">
          {/* Step 0: Initial Email */}
          <div className="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700/60 flex flex-col gap-1">
            <span className="text-[10px] font-mono uppercase text-brand-400 font-bold">Step 1</span>
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <Send className="w-3.5 h-3.5 text-brand-400" />
              Initial Campaign Email
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Dispatched to verified contact list</p>
          </div>

          {/* Wait Interval 1 */}
          <div className="hidden lg:flex flex-col items-center justify-center text-center">
            <div className="flex items-center gap-1 text-[11px] text-amber-400 font-semibold mb-1">
              <Clock className="w-3 h-3" />
              <span>Wait 48h (2 Days)</span>
            </div>
            <div className="w-full flex items-center">
              <div className="h-0.5 bg-slate-700 flex-1"></div>
              <ArrowRight className="w-4 h-4 text-brand-400 -ml-1" />
            </div>
            <span className="text-[10px] text-slate-400 mt-1">Monitors IMAP Mailbox</span>
          </div>

          {/* Step 1: Follow-up 1 */}
          <div className="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700/60 flex flex-col gap-1">
            <span className="text-[10px] font-mono uppercase text-accent-400 font-bold">Step 2</span>
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <Repeat className="w-3.5 h-3.5 text-accent-400" />
              Follow-up #1 Email
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Sent ONLY if no genuine reply arrived</p>
          </div>

          {/* Wait Interval 2 */}
          <div className="hidden lg:flex flex-col items-center justify-center text-center">
            <div className="flex items-center gap-1 text-[11px] text-amber-400 font-semibold mb-1">
              <Clock className="w-3 h-3" />
              <span>Wait 48h (2 Days)</span>
            </div>
            <div className="w-full flex items-center">
              <div className="h-0.5 bg-slate-700 flex-1"></div>
              <ArrowRight className="w-4 h-4 text-brand-400 -ml-1" />
            </div>
            <span className="text-[10px] text-slate-400 mt-1">Checks In-Reply-To Header</span>
          </div>

          {/* Step 2: Follow-up 2 / Complete */}
          <div className="bg-slate-800/80 p-3.5 rounded-xl border border-slate-700/60 flex flex-col gap-1">
            <span className="text-[10px] font-mono uppercase text-emerald-400 font-bold">Step 3</span>
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              Follow-up #2 / Sequence Ends
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Final touchpoint, capped to protect domain</p>
          </div>
        </div>
      </div>

      {/* Main Configuration Card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Campaign Picker & Global Sequence Settings */}
        <div className="lg:col-span-1 space-y-5">
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card space-y-4">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
              <Sliders className="w-4 h-4 text-brand-600" />
              <span>Campaign Sequence Settings</span>
            </h2>

            {/* Campaign Selection */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Target Campaign
              </label>
              <select
                value={selectedCampaignId}
                onChange={(e) => handleSelectCampaign(e.target.value)}
                className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              >
                {campaigns.map((camp) => (
                  <option key={camp._id} value={camp._id}>
                    {camp.name} ({camp.status})
                  </option>
                ))}
              </select>
            </div>

            {/* Enable/Disable Toggle */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <span className="text-xs font-bold text-slate-800 block">Automated Follow-ups</span>
                <span className="text-[11px] text-slate-500">Enable 2-day cadence runner</span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-brand-600"></div>
              </label>
            </div>

            {/* Pause/Resume Toggle */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <span className="text-xs font-bold text-slate-800 block">Pause Sequence</span>
                <span className="text-[11px] text-slate-500">Temporarily suspend dispatches</span>
              </div>
              <button
                type="button"
                onClick={() => setIsPaused(!isPaused)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  isPaused
                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                    : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                }`}
              >
                {isPaused ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPaused ? 'Paused' : 'Active'}</span>
              </button>
            </div>

            {/* Waiting Period */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Default Delay Between Follow-ups (Hours)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  max="168"
                  value={waitHours}
                  onChange={(e) => setWaitHours(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
                <span className="text-xs font-bold text-slate-500 whitespace-nowrap">
                  ({(waitHours / 24).toFixed(1)} Days)
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">Standard requirement: 48 hours (2 days)</p>
            </div>

            {/* Max Follow-up Touches */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Max Follow-ups Per Contact
              </label>
              <select
                value={maxFollowUps}
                onChange={(e) => setMaxFollowUps(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              >
                <option value={1}>1 Follow-up (Polite touchpoint)</option>
                <option value={2}>2 Follow-ups (Standard sequence)</option>
                <option value={3}>3 Follow-ups (High touch)</option>
                <option value={4}>4 Follow-ups (Maximum allowable)</option>
              </select>
            </div>

            {/* Campaign Summary Metrics */}
            {selectedCampaign && (
              <div className="p-3.5 rounded-xl bg-brand-50/50 border border-brand-100 space-y-2 text-xs">
                <span className="font-bold text-brand-900 block">Campaign Stats:</span>
                <div className="flex justify-between text-slate-600">
                  <span>Emails Sent:</span>
                  <span className="font-semibold text-slate-900">{selectedCampaign.sentCount || 0}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Replies Received:</span>
                  <span className="font-semibold text-emerald-600 font-bold">{selectedCampaign.repliedCount || 0}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Follow-ups Dispatched:</span>
                  <span className="font-semibold text-accent-700 font-bold">{selectedCampaign.followUpCount || 0}</span>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={saving}
              onClick={handleSaveConfig}
              className="w-full py-2.5 rounded-xl bg-brand-600 text-white text-xs font-semibold hover:bg-brand-700 flex items-center justify-center gap-2 shadow-sm disabled:opacity-60 transition-colors"
            >
              {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>Save Sequence Configuration</span>
            </button>
          </div>
        </div>

        {/* Right: Step-by-Step Follow-up Sequence Templates */}
        <div className="lg:col-span-2 space-y-5">
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-accent-600" />
                  <span>Sequential Follow-up Step Templates</span>
                </h2>
                <p className="text-xs text-slate-500">
                  Customize the subject and personalized message for each sequential touchpoint.
                </p>
              </div>

              <button
                type="button"
                onClick={handleAddStep}
                className="px-3 py-1.5 rounded-xl bg-accent-50 border border-accent-200 text-accent-700 text-xs font-semibold hover:bg-accent-100 flex items-center gap-1.5 self-start sm:self-auto transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Step</span>
              </button>
            </div>

            {/* Sequence Steps List */}
            <div className="space-y-4">
              {sequences.map((seq, index) => (
                <div
                  key={index}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-brand-200 transition-all space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-brand-600 text-white text-[11px] font-bold flex items-center justify-center">
                        {seq.stepNumber || index + 1}
                      </span>
                      <span className="text-xs font-bold text-slate-900">
                        Follow-up #{seq.stepNumber || index + 1}
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 font-medium inline-flex items-center gap-1">
                        Delay:
                        <input
                          type="number"
                          min="1"
                          max="720"
                          value={seq.delayHours || 48}
                          onChange={(e) => handleUpdateStep(index, 'delayHours', Math.max(1, Math.min(720, Number(e.target.value) || 1)))}
                          className="w-12 bg-white border border-amber-200 rounded px-1 py-0 text-center text-[11px] font-bold text-amber-800 focus:outline-none"
                        />
                        h
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewStep(seq)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-slate-100 transition-colors"
                        title="Preview with sample contact data"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      {sequences.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveStep(index)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                          title="Remove step"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Subject input */}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Email Subject
                    </label>
                    <input
                      type="text"
                      value={seq.subject || ''}
                      onChange={(e) => handleUpdateStep(index, 'subject', e.target.value)}
                      placeholder="Following Up – {{originalSubject}}"
                      className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-medium text-slate-800"
                    />
                  </div>

                  {/* Body Textarea */}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Email Message Body (Dynamic Variables Supported)
                    </label>
                    <textarea
                      rows={4}
                      value={seq.body || ''}
                      onChange={(e) => handleUpdateStep(index, 'body', e.target.value)}
                      placeholder="Hi {{firstName}},\n\nI wanted to follow up on my previous email regarding {{companyName}}..."
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-mono text-slate-800"
                    />
                  </div>

                  {/* Variable Pills */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] text-slate-400 font-semibold">Insert tags:</span>
                    {['{{firstName}}', '{{companyName}}', '{{originalSubject}}', '{{senderName}}'].map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleUpdateStep(index, 'body', (seq.body || '') + ' ' + tag)}
                        className="px-2 py-0.5 rounded text-[10px] bg-slate-200/80 hover:bg-brand-50 hover:text-brand-700 hover:border-brand-200 border border-slate-300 font-mono transition-colors"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* Guarantee Information Notice */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-600">
              <div className="flex items-center gap-2 text-slate-900 font-bold">
                <HelpCircle className="w-4 h-4 text-brand-600" />
                <span>How the Follow-up Sequence Engine Works</span>
              </div>
              <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-500">
                <li>Initial outbound campaign email is assigned a 48-hour countdown watchdog job.</li>
                <li>When the 48-hour timer lapses, the engine verifies the mailbox via IMAP before dispatching.</li>
                <li>If the contact has replied (matched via email, In-Reply-To, or thread), all further follow-ups are immediately cancelled.</li>
                <li>Out-of-office (OOO) and auto-responders are tagged as auto-replies and do NOT prematurely terminate human follow-up sequences.</li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* Live Preview Modal */}
      {previewStep && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-brand-400" />
                <span className="text-xs font-bold">Live Personalization Preview (Follow-up #{previewStep.stepNumber})</span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewStep(null)}
                className="text-slate-400 hover:text-white text-xs font-bold"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4">
              {(() => {
                const sampleContact = {
                  firstName: 'Arun',
                  lastName: 'Sharma',
                  companyName: 'Acme Global',
                  email: 'arun@acmeglobal.com'
                };
                const globals = {
                  originalSubject: 'Exclusive Partnership Invitation',
                  senderName: 'MailFlow Team'
                };
                const subj = replaceVariables(previewStep.subject || '', sampleContact, globals);
                const bod = replaceVariables(previewStep.body || '', sampleContact, globals);
                return (
                  <>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                      <div>
                        <span className="text-slate-400 font-semibold">Subject: </span>
                        <span className="font-bold text-slate-800">{subj}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-semibold">To: </span>
                        <span className="font-medium text-slate-700">Arun Sharma &lt;arun@acmeglobal.com&gt;</span>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl border border-slate-200 bg-white min-h-[140px] text-xs font-sans text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {bod}
                    </div>
                  </>
                );
              })()}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setPreviewStep(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                >
                  Close Preview
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FollowUpAutomationPage;
