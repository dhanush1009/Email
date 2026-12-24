import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Send,
  Calendar,
  Eye,
  FileCheck,
  Save,
  Sparkles,
  Paperclip,
  CheckCircle2,
  AlertTriangle,
  Users,
  LayoutTemplate,
  Mail,
  Loader2,
  HelpCircle,
  Clock,
  Repeat,
  ShieldCheck,
  FolderPlus,
  Plus,
  Tag,
  Check
} from 'lucide-react';
import PersonalizationTagDropdown from '../components/campaign/PersonalizationTagDropdown';
import LivePreviewModal from '../components/campaign/LivePreviewModal';
import TemplateSelectorModal from '../components/campaign/TemplateSelectorModal';
import TestEmailModal from '../components/campaign/TestEmailModal';
import { campaignService } from '../services/campaignService';
import { contactService } from '../services/contactService';
import { analyticsService } from '../services/analyticsService';
import { useNotification } from '../context/NotificationContext';
import { useAuth } from '../context/AuthContext';
import { validatePersonalization, extractVariables } from '../utils/personalization';
import { validateCampaign } from '../utils/validators';
import confetti from 'canvas-confetti';

const CampaignBuilderPage = () => {
  const [searchParams] = useSearchParams();
  const editId = searchParams.get('id');
  const navigate = useNavigate();
  const { success, error, warning } = useNotification();

  const { user } = useAuth();

  // Campaign Form State
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [senderName, setSenderName] = useState(user?.smtpSettings?.fromName || user?.company || user?.name || '');
  const [senderEmail, setSenderEmail] = useState(user?.smtpSettings?.fromEmail || user?.email || '');
  const [draftId, setDraftId] = useState(editId || null);
  const [audienceSummary, setAudienceSummary] = useState(null);
  const [replyTo, setReplyTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [recipientType, setRecipientType] = useState('all'); // 'all' | 'group' | 'category' | 'csv'
  const [selectedGroup, setSelectedGroup] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [categoryOptions, setCategoryOptions] = useState([]);
  const [groupContacts, setGroupContacts] = useState([]);
  const [loadingAudience, setLoadingAudience] = useState(false);
  const [showGroupPicker, setShowGroupPicker] = useState(false);
  const [pickerSelectedIds, setPickerSelectedIds] = useState(new Set());
  const [addingToGroup, setAddingToGroup] = useState(false);
  const [attachments, setAttachments] = useState([]);

  // Scheduling State
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleTime, setScheduleTime] = useState('');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');

  // Automated Follow-up State
  const [enableFollowUps, setEnableFollowUps] = useState(true);
  const [followUpWaitHours, setFollowUpWaitHours] = useState(48);
  const [followUpMax, setFollowUpMax] = useState(2);

  // Modals
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isTemplateSelectorOpen, setIsTemplateSelectorOpen] = useState(false);
  const [isTestEmailOpen, setIsTestEmailOpen] = useState(false);

  // Data
  const [contacts, setContacts] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [systemHealth, setSystemHealth] = useState(null);

  const subjectInputRef = useRef(null);
  const bodyTextareaRef = useRef(null);
  const [activeInput, setActiveInput] = useState('body'); // 'subject' | 'body'

  // Load Initial Contacts & Groups
  useEffect(() => {
    const fetchData = async () => {
      try {
        const [contactsRes, groupsRes, catStatsRes, healthRes] = await Promise.all([
          contactService.getContacts({ limit: 200 }),
          contactService.getGroups(),
          contactService.getCategoryStats().catch(() => null),
          analyticsService.getSystemHealth().catch(() => null)
        ]);
        if (healthRes) setSystemHealth(healthRes);
        setContacts(contactsRes.contacts || []);
        setGroups(groupsRes.groups || []);
        if (catStatsRes?.categoryCounts) {
          setCategoryOptions(Object.entries(catStatsRes.categoryCounts));
        }

        if (editId) {
          const camp = await campaignService.getCampaign(editId);
          if (camp) {
            setName(camp.name || '');
            setDescription(camp.description || '');
            setSenderName(camp.senderName || '');
            setSenderEmail(camp.senderEmail || '');
            setReplyTo(camp.replyTo || '');
            setSubject(camp.subject || '');
            setBody(camp.body || '');
            setRecipientType(camp.recipientType || 'all');
            setSelectedGroup(camp.group || '');
            setSelectedCategory(camp.category || '');
            if (camp.scheduledAt) {
              setIsScheduled(true);
              const d = new Date(camp.scheduledAt);
              const pad = (n) => String(n).padStart(2, '0');
              setScheduleDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
              setScheduleTime(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
            }
            if (camp.followUpConfig) {
              setEnableFollowUps(camp.followUpConfig.enabled !== false);
              setFollowUpWaitHours(camp.followUpConfig.waitHours || 48);
              setFollowUpMax(camp.followUpConfig.maxFollowUps || 2);
            }
          }
        } else {
          // Check if template was selected from Templates Library
          const savedTemplate = sessionStorage.getItem('mailflow_selected_template');
          if (savedTemplate) {
            try {
              const tmpl = JSON.parse(savedTemplate);
              sessionStorage.removeItem('mailflow_selected_template');
              if (tmpl.name) setName(`${tmpl.name} Campaign`);
              if (tmpl.subject) setSubject(tmpl.subject);
              if (tmpl.html || tmpl.body) setBody(tmpl.html || tmpl.body);
            } catch (e) {
              console.warn('Could not parse saved template:', e);
            }
          }
        }
      } catch (err) {
        console.error('Failed to load initial campaign builder data:', err);
      }
    };
    fetchData();
  }, [editId]);

  // Insert Variable at cursor position
  const handleInsertTag = (tag) => {
    if (activeInput === 'subject') {
      const input = subjectInputRef.current;
      if (!input) {
        setSubject((prev) => prev + tag);
        return;
      }
      const start = input.selectionStart || 0;
      const end = input.selectionEnd || 0;
      const newSubject = subject.substring(0, start) + tag + subject.substring(end);
      setSubject(newSubject);
      setTimeout(() => {
        input.focus();
        input.setSelectionRange(start + tag.length, start + tag.length);
      }, 50);
    } else {
      const textarea = bodyTextareaRef.current;
      if (!textarea) {
        setBody((prev) => prev + tag);
        return;
      }
      const start = textarea.selectionStart || 0;
      const end = textarea.selectionEnd || 0;
      const newBody = body.substring(0, start) + tag + body.substring(end);
      setBody(newBody);
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(start + tag.length, start + tag.length);
      }, 50);
    }
  };

  // Run dynamic personalization validation check
  const personalizationCheck = validatePersonalization(subject, body, contacts);

  // Handle template selection
  const handleSelectTemplate = (tmpl) => {
    setSubject(tmpl.subject);
    setBody(tmpl.html);
    if (!name) setName(`${tmpl.name} Campaign`);
    success(`Loaded template: "${tmpl.name}"`);
  };

  // Build Payload
  const buildCampaignData = (status = 'draft') => {
    let scheduledAt = null;
    if (isScheduled && scheduleDate && scheduleTime) {
      scheduledAt = new Date(`${scheduleDate}T${scheduleTime}:00`);
    }

    return {
      name: name.trim(),
      description: description.trim(),
      senderName: senderName.trim(),
      senderEmail: senderEmail.trim(),
      replyTo: replyTo.trim(),
      subject: subject.trim(),
      body: body.trim(),
      recipientType,
      group: recipientType === 'group' ? selectedGroup : undefined,
      category: recipientType === 'category' ? selectedCategory : undefined,
      scheduledAt,
      timezone,
      status,
      followUpConfig: {
        enabled: enableFollowUps,
        waitHours: Number(followUpWaitHours) || 48,
        maxFollowUps: Number(followUpMax) || 2,
        isPaused: false
      }
    };
  };

  const refreshAudienceState = async () => {
    setLoadingAudience(true);
    try {
      const [summaryRes, segmentContactsRes] = await Promise.all([
        campaignService.getAudienceSummary({
          recipientType,
          group: recipientType === 'group' ? selectedGroup : undefined,
          category: recipientType === 'category' ? selectedCategory : undefined
        }),
        recipientType === 'group' && selectedGroup
          ? contactService.getContacts({ group: selectedGroup, limit: 200 })
          : recipientType === 'category' && selectedCategory
          ? contactService.getContacts({ category: selectedCategory, limit: 200 })
          : Promise.resolve({ contacts: [] })
      ]);
      setAudienceSummary(summaryRes);
      setGroupContacts(segmentContactsRes.contacts || []);
    } catch (_) {
    } finally {
      setLoadingAudience(false);
    }
  };

  useEffect(() => {
    refreshAudienceState();
  }, [recipientType, selectedGroup, selectedCategory]);

  const handleAssignPickerToGroup = async () => {
    if (!selectedGroup || pickerSelectedIds.size === 0) return;
    setAddingToGroup(true);
    try {
      const res = await contactService.assignContactsToGroup({
        contactIds: Array.from(pickerSelectedIds),
        groupName: selectedGroup
      });
      success(res.message || `Added ${pickerSelectedIds.size} contact(s) to "${selectedGroup}".`);
      setPickerSelectedIds(new Set());
      setShowGroupPicker(false);
      const [contactsRes, groupsRes] = await Promise.all([
        contactService.getContacts({ limit: 200 }),
        contactService.getGroups()
      ]);
      setContacts(contactsRes.contacts || []);
      setGroups(groupsRes.groups || []);
      await refreshAudienceState();
    } catch (err) {
      error(err.response?.data?.message || 'Failed to add contacts to group.');
    } finally {
      setAddingToGroup(false);
    }
  };

  // Save Draft
  const handleSaveDraft = async () => {
    if (!name.trim()) {
      error('Please give your campaign a name before saving as draft.');
      return;
    }
    setIsSubmitting(true);
    try {
      const targetId = editId || draftId;
      const data = buildCampaignData('draft');
      if (targetId) {
        await campaignService.updateCampaign(targetId, data);
      } else {
        const created = await campaignService.createCampaign(data);
        setDraftId(created._id || created.id);
      }
      success('Campaign draft saved successfully!');
      navigate('/campaigns');
    } catch (err) {
      error(err.response?.data?.message || 'Failed to save draft.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Send or Schedule Campaign
  const handleLaunchCampaign = async () => {
    const { isValid, errors } = validateCampaign({
      name,
      senderName,
      senderEmail,
      subject,
      body
    });

    if (!isValid) {
      const firstError = Object.values(errors)[0];
      error(firstError);
      return;
    }

    if (recipientType === 'group' && !selectedGroup) {
      error('Please select a recipient group.');
      return;
    }

    if (isScheduled && (!scheduleDate || !scheduleTime)) {
      error('Please select both a scheduled date and time.');
      return;
    }

    if (recipientType === 'group' && !selectedGroup) {
      error('Please select a target contact group before launching.');
      return;
    }
    if (recipientType === 'category' && !selectedCategory) {
      error('Please select a target contact category before launching.');
      return;
    }
    if (audienceSummary && audienceSummary.eligible === 0) {
      error(
        recipientType === 'group'
          ? `Group "${selectedGroup}" has 0 eligible contacts. Add contacts to this group first before sending.`
          : 'No eligible active contacts found for this audience.'
      );
      return;
    }

    if (isScheduled) {
      if (!scheduleDate || !scheduleTime) {
        error('Please choose a schedule date and time.');
        return;
      }
      const parsedSchedule = new Date(`${scheduleDate}T${scheduleTime}:00`);
      if (Number.isNaN(parsedSchedule.getTime()) || parsedSchedule <= new Date()) {
        error('Scheduled date and time must be in the future.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const data = buildCampaignData('draft');
      let campaignId = editId || draftId;

      if (campaignId) {
        await campaignService.updateCampaign(campaignId, data);
      } else {
        const created = await campaignService.createCampaign(data);
        campaignId = created._id || created.id;
        setDraftId(campaignId);
      }

      if (isScheduled) {
        await campaignService.scheduleCampaign(campaignId, {
          scheduledAt: data.scheduledAt,
          timezone
        });
        success('Campaign scheduled successfully! View in the Scheduler Calendar.');
      } else {
        const sendRes = await campaignService.sendCampaign(campaignId);
        if (!sendRes?.dispatched) {
          error(sendRes?.message || 'No eligible emails matched the selected audience. No mails were sent.');
          return;
        }
        confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
        success(`Campaign dispatched to ${sendRes.dispatched} recipient(s)! Delivering emails with dynamic personalizations...`);
      }

      navigate('/campaigns');
    } catch (err) {
      console.error('[CampaignBuilder] Launch campaign failed:', err.response?.data || err);
      error(err.response?.data?.message || 'Failed to launch campaign.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const detectedVars = extractVariables(`${subject} ${body}`);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            {editId ? 'Edit Campaign' : 'Create Email Campaign'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Personalize your subject and message dynamically for every recipient, test delivery, and queue or schedule.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsTemplateSelectorOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <LayoutTemplate className="w-3.5 h-3.5 text-brand-600" />
            <span>Load Template</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPreviewOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Eye className="w-3.5 h-3.5 text-slate-600" />
            <span>Live Preview</span>
          </button>

          <button
            type="button"
            onClick={() => setIsTestEmailOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-accent-50 border border-accent-200 text-accent-700 text-xs font-semibold hover:bg-accent-100 flex items-center gap-1.5 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send Test</span>
          </button>

          <button
            type="button"
            onClick={handleSaveDraft}
            disabled={isSubmitting}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <Save className="w-3.5 h-3.5 text-slate-400" />
            <span>Save Draft</span>
          </button>

          <button
            type="button"
            onClick={handleLaunchCampaign}
            disabled={isSubmitting}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-accent-600 hover:from-brand-700 hover:to-accent-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-md shadow-brand-500/25 transition-all disabled:opacity-50"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isScheduled ? (
              <Calendar className="w-4 h-4" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span>{isScheduled ? 'Schedule Campaign' : 'Send Campaign Now'}</span>
          </button>
        </div>
      </div>

      {systemHealth?.redis?.mode === 'degraded-paused' && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="text-xs text-rose-900 flex-1">
            <p className="font-bold">Backend Queue Paused (Redis Disconnected)</p>
            <p className="mt-0.5 leading-relaxed">
              Campaign sending is paused on the backend because Redis is unreachable or over quota. Update <code>REDIS_URL</code> or set <code>ALLOW_IN_MEMORY_QUEUE_FALLBACK=true</code> on your backend server to send emails.
            </p>
          </div>
        </div>
      )}

      {/* Personalization Validation Report Banner */}
      {personalizationCheck.warnings.length > 0 && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-900 flex-1">
            <p className="font-bold">Personalization Notice</p>
            {personalizationCheck.warnings.map((w, idx) => (
              <p key={idx} className="mt-0.5 leading-relaxed">
                {w.message}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Main Campaign Builder Form Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Form Details & Editor */}
        <div className="lg:col-span-2 space-y-6">
          {/* General Campaign Settings Card */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card space-y-4">
            <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
              Campaign Configuration
            </h3>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Campaign Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Q4 Executive Outreach, Summer Hiring Batch #1"
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Sender Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="MailFlow Team"
                  className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Sender Email <span className="text-rose-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                  placeholder="outreach@yourdomain.com"
                  className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reply-To Email (Optional)
              </label>
              <input
                type="email"
                value={replyTo}
                onChange={(e) => setReplyTo(e.target.value)}
                placeholder="replies@yourdomain.com"
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>
          </div>

          {/* Email Content & Personalization Editor */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Email Message</h3>
                <p className="text-[11px] text-slate-400">
                  Subject and body support full HTML and dynamic tags
                </p>
              </div>

              {/* Variable Insertion Dropdown (Requirement 6) */}
              <PersonalizationTagDropdown onInsertTag={handleInsertTag} />
            </div>

            {/* Subject Line Input */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">
                  Email Subject <span className="text-rose-500">*</span>
                </label>
                <span className="text-[10px] text-slate-400">Click dropdown above to insert tag</span>
              </div>
              <input
                ref={subjectInputRef}
                type="text"
                required
                value={subject}
                onFocus={() => setActiveInput('subject')}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Hello {{firstName|there}}, quick opportunity for you at {{companyName}}"
                className="w-full px-3.5 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl font-medium focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
              />
            </div>

            {/* Email Body Editor */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">
                  Email HTML Content <span className="text-rose-500">*</span>
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-400">
                    Supports inline HTML and {"{{variables}}"}
                  </span>
                </div>
              </div>
              <textarea
                ref={bodyTextareaRef}
                required
                rows={14}
                value={body}
                onFocus={() => setActiveInput('body')}
                onChange={(e) => setBody(e.target.value)}
                placeholder={`Hello {{firstName}},\n\nWe are excited to inform you that we have an opportunity for you at {{companyName}}.\nYour registered email is {{email}}.\n\nRegards,\nMailFlow Team.`}
                className="w-full p-4 font-mono text-xs leading-relaxed bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 text-slate-800"
              />
            </div>

            {/* Detected Variables Tags Bar */}
            {detectedVars.length > 0 && (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <span className="text-[11px] font-semibold text-slate-600 block mb-1.5">
                  Detected Personalization Variables ({detectedVars.length}):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {detectedVars.map((v) => (
                    <span
                      key={v.key}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-brand-700 text-[11px] font-mono shadow-2xs"
                    >
                      <span>{v.raw}</span>
                      {v.fallback && (
                        <span className="text-[10px] text-emerald-600 font-sans font-medium">
                          (fallback: {v.fallback})
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Audience, Scheduling & Checklist */}
        <div className="space-y-6">
          {/* Audience Selection Card */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 border-b border-slate-100 pb-2">
              <Users className="w-4 h-4 text-brand-600" />
              <span>Recipient Audience</span>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors text-xs font-semibold text-slate-800">
                <input
                  type="radio"
                  name="recipientType"
                  value="all"
                  checked={recipientType === 'all'}
                  onChange={() => setRecipientType('all')}
                  className="text-brand-600 focus:ring-brand-500"
                />
                <div>
                  <div>All Verified Contacts</div>
                  <div className="text-[11px] font-normal text-slate-400">
                    Send to {recipientType === 'all' ? (audienceSummary?.eligible ?? contacts.length) : contacts.length} eligible active contacts
                  </div>
                </div>
              </label>

              <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors text-xs font-semibold text-slate-800">
                <input
                  type="radio"
                  name="recipientType"
                  value="group"
                  checked={recipientType === 'group'}
                  onChange={() => setRecipientType('group')}
                  className="text-brand-600 focus:ring-brand-500"
                />
                <div>
                  <div>Filter by Group</div>
                  <div className="text-[11px] font-normal text-slate-400">
                    Send to contacts in a specific segment
                  </div>
                </div>
              </label>

              <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition-colors text-xs font-semibold text-slate-800">
                <input
                  type="radio"
                  name="recipientType"
                  value="category"
                  checked={recipientType === 'category'}
                  onChange={() => setRecipientType('category')}
                  className="text-brand-600 focus:ring-brand-500"
                />
                <div>
                  <div>Filter by Category</div>
                  <div className="text-[11px] font-normal text-slate-400">
                    Send to a dedicated category (e.g. Real Estate, Video Editing)
                  </div>
                </div>
              </label>
            </div>

            {recipientType === 'group' && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Select Group
                  </label>
                  <select
                    value={selectedGroup}
                    onChange={(e) => {
                      setSelectedGroup(e.target.value);
                      setPickerSelectedIds(new Set());
                    }}
                    className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  >
                    <option value="">-- Choose a group --</option>
                    {groups.map((g) => (
                      <option key={g._id || g.name} value={g.name}>
                        {g.name} ({g.contactCount ?? 0} {g.contactCount === 1 ? 'contact' : 'contacts'})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedGroup && (
                  <div
                    className={`p-3 rounded-xl border text-xs space-y-2 ${
                      audienceSummary?.eligible > 0
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">
                        {loadingAudience
                          ? 'Checking group recipients...'
                          : audienceSummary?.eligible > 0
                          ? `Ready: ${audienceSummary.eligible} eligible contact(s) in "${selectedGroup}"`
                          : `0 eligible emails in group "${selectedGroup}"`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowGroupPicker((prev) => !prev)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-brand-700 hover:bg-brand-50 font-semibold text-[11px] inline-flex items-center gap-1 shrink-0"
                      >
                        <FolderPlus className="w-3 h-3" />
                        <span>{showGroupPicker ? 'Hide Picker' : '+ Add Emails to Group'}</span>
                      </button>
                    </div>

                    {groupContacts.length > 0 && (
                      <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto pt-1">
                        {groupContacts.slice(0, 12).map((c) => (
                          <span
                            key={c._id || c.email}
                            className="px-2 py-0.5 rounded-md bg-white/90 border border-slate-200 text-[10px] font-mono text-slate-700"
                          >
                            {c.email}
                          </span>
                        ))}
                        {groupContacts.length > 12 && (
                          <span className="text-[10px] text-slate-500 px-1 py-0.5">
                            +{groupContacts.length - 12} more
                          </span>
                        )}
                      </div>
                    )}

                    {audienceSummary && audienceSummary.total > (audienceSummary.eligible || 0) && (() => {
                      const ex = audienceSummary.excluded || {};
                      const parts = [
                        ex.unsubscribed ? `${ex.unsubscribed} unsubscribed` : null,
                        ex.bounced ? `${ex.bounced} bounced` : null,
                        ex.blocked ? `${ex.blocked} blocked` : null,
                        ex.invalid ? `${ex.invalid} invalid` : null,
                        ex.risky ? `${ex.risky} risky` : null,
                        ex.suppressed ? `${ex.suppressed} suppressed` : null
                      ].filter(Boolean);
                      const recoverableIds = groupContacts
                        .filter((c) => (c.isBounced || c.isBlocked) && !c.isUnsubscribed)
                        .map((c) => c._id || c.id);

                      return (
                        <div className="text-[10px] space-y-1.5 opacity-95">
                          <p>
                            {audienceSummary.total - audienceSummary.eligible} contact(s) skipped
                            {parts.length > 0 ? `: ${parts.join(', ')}.` : '.'}
                          </p>
                          {recoverableIds.length > 0 && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await contactService.reactivateContacts(recoverableIds);
                                  success(`Reactivated ${recoverableIds.length} contact(s) in "${selectedGroup}".`);
                                  await refreshAudienceState();
                                } catch (err) {
                                  error(err.response?.data?.message || 'Failed to reactivate contacts.');
                                }
                              }}
                              className="px-2 py-1 rounded-md bg-white border border-amber-300 text-amber-800 hover:bg-amber-100 font-semibold"
                            >
                              Clear Bounce/Block & Reactivate ({recoverableIds.length})
                            </button>
                          )}
                        </div>
                      );
                    })()}

                    {showGroupPicker && (
                      <div className="mt-2 pt-2 border-t border-slate-200/80 space-y-2">
                        <div className="text-[11px] font-semibold text-slate-700">
                          Select contacts below to add them into "{selectedGroup}":
                        </div>
                        <div className="max-h-40 overflow-y-auto bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                          {contacts
                            .filter((c) => String(c.group || '').trim().toLowerCase() !== selectedGroup.trim().toLowerCase())
                            .map((c) => {
                              const cid = c._id || c.id;
                              const checked = pickerSelectedIds.has(cid);
                              return (
                                <label
                                  key={cid}
                                  className="flex items-center justify-between px-2.5 py-1.5 text-[11px] cursor-pointer hover:bg-slate-50"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => {
                                        setPickerSelectedIds((prev) => {
                                          const next = new Set(prev);
                                          if (next.has(cid)) next.delete(cid);
                                          else next.add(cid);
                                          return next;
                                        });
                                      }}
                                      className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                                    />
                                    <span className="font-mono text-slate-800 truncate">{c.email}</span>
                                  </div>
                                  <span className="text-[10px] text-slate-400 shrink-0 ml-2">
                                    {c.group ? `Group: ${c.group}` : c.category || 'Unassigned'}
                                  </span>
                                </label>
                              );
                            })}
                        </div>
                        <button
                          type="button"
                          disabled={addingToGroup || pickerSelectedIds.size === 0}
                          onClick={handleAssignPickerToGroup}
                          className="w-full py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold disabled:opacity-40 flex items-center justify-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>
                            {addingToGroup
                              ? 'Adding to group...'
                              : `Add ${pickerSelectedIds.size} Selected to "${selectedGroup}"`}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {recipientType === 'category' && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Category
                </label>
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                >
                  <option value="">-- Choose a category --</option>
                  {categoryOptions.map(([cat, count]) => (
                    <option key={cat} value={cat}>
                      {cat} ({count} contacts)
                    </option>
                  ))}
                </select>
                {selectedCategory && (
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                    {loadingAudience
                      ? 'Checking category contacts...'
                      : `${audienceSummary?.eligible ?? 0} eligible contact(s) in category "${selectedCategory}"`}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Email Scheduler Card (Requirement 9) */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Clock className="w-4 h-4 text-accent-600" />
                <span>Campaign Scheduling</span>
              </div>
              <input
                type="checkbox"
                checked={isScheduled}
                onChange={(e) => setIsScheduled(e.target.checked)}
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 h-4 w-4"
              />
            </div>

            {isScheduled ? (
              <div className="space-y-3 animate-in fade-in duration-150">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Send Date
                  </label>
                  <input
                    type="date"
                    required
                    min={new Date().toISOString().split('T')[0]}
                    value={scheduleDate}
                    onChange={(e) => setScheduleDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Send Time
                  </label>
                  <input
                    type="time"
                    required
                    value={scheduleTime}
                    onChange={(e) => setScheduleTime(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Timezone
                  </label>
                  <input
                    type="text"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl font-mono text-slate-700"
                  />
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Enable scheduling to execute automatically on future dates. Leave unchecked to dispatch immediately to BullMQ queue.
              </p>
            )}
          </div>

          {/* Automated Follow-up Sequence Card (Feature 1) */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Repeat className="w-4 h-4 text-brand-600" />
                <span>Automated Follow-up</span>
              </div>
              <input
                type="checkbox"
                checked={enableFollowUps}
                onChange={(e) => setEnableFollowUps(e.target.checked)}
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 h-4 w-4"
              />
            </div>

            {enableFollowUps ? (
              <div className="space-y-3 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Wait Period
                  </label>
                  <span className="text-[11px] font-bold text-brand-600">
                    {followUpWaitHours}h ({(followUpWaitHours / 24).toFixed(0)} days)
                  </span>
                </div>
                <select
                  value={followUpWaitHours}
                  onChange={(e) => setFollowUpWaitHours(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-medium"
                >
                  <option value={24}>24 Hours (1 Day)</option>
                  <option value={48}>48 Hours (2 Days - Recommended)</option>
                  <option value={72}>72 Hours (3 Days)</option>
                  <option value={96}>96 Hours (4 Days)</option>
                </select>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Max Follow-ups
                  </label>
                  <select
                    value={followUpMax}
                    onChange={(e) => setFollowUpMax(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 font-medium"
                  >
                    <option value={1}>1 Follow-up</option>
                    <option value={2}>2 Follow-ups (Default Sequence)</option>
                    <option value={3}>3 Follow-ups</option>
                  </select>
                </div>

                <div className="p-2.5 rounded-xl bg-brand-50/60 border border-brand-100 text-[11px] text-slate-600 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-brand-800">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Auto-Stop on Reply</span>
                  </div>
                  <p className="text-slate-500 text-[10px] leading-tight">
                    Follow-ups halt automatically when recipient replies. OOO messages are ignored.
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Automated follow-ups disabled. Initial email only will be dispatched.
              </p>
            )}
          </div>

          {/* Pre-flight Launch Checklist */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2.5 text-xs">
            <span className="font-bold text-slate-900 block">Deliverability Checklist:</span>
            <div className="flex items-center gap-2 text-slate-600">
              <CheckCircle2 className={`w-3.5 h-3.5 ${name ? 'text-emerald-500' : 'text-slate-300'}`} />
              <span>Campaign name defined</span>
            </div>
            <div className="flex items-center gap-2 text-slate-600">
              <CheckCircle2 className={`w-3.5 h-3.5 ${subject ? 'text-emerald-500' : 'text-slate-300'}`} />
              <span>Personalized subject configured</span>
            </div>
            <div className="flex items-center gap-2 text-slate-600">
              <CheckCircle2 className={`w-3.5 h-3.5 ${body ? 'text-emerald-500' : 'text-slate-300'}`} />
              <span>Email body copy ready</span>
            </div>
            <div className="flex items-center gap-2 text-slate-600">
              <CheckCircle2 className={`w-3.5 h-3.5 text-emerald-500`} />
              <span>Unsubscribe header automatically injected</span>
            </div>
            <div className="flex items-center gap-2 text-slate-600">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              <span>Verification guard active (Invalid & Risky addresses excluded)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      <LivePreviewModal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        campaign={{ name, subject, body, senderName, senderEmail }}
        contacts={contacts}
      />

      <TemplateSelectorModal
        isOpen={isTemplateSelectorOpen}
        onClose={() => setIsTemplateSelectorOpen(false)}
        onSelectTemplate={handleSelectTemplate}
      />

      <TestEmailModal
        isOpen={isTestEmailOpen}
        onClose={() => setIsTestEmailOpen(false)}
        campaign={{ name, subject, body, senderName, senderEmail }}
      />
    </div>
  );
};

export default CampaignBuilderPage;
