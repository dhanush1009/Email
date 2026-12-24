import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  ShieldAlert,
  Upload,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  HelpCircle,
  Users,
  Search,
  Filter,
  Download,
  RefreshCw,
  FolderPlus,
  FileSpreadsheet,
  Check,
  X,
  Sparkles,
  Server,
  Mail,
  Lock,
  Unlock,
  Eye,
  Info,
  Trash2,
  Tag,
  Edit2
} from 'lucide-react';
import { verificationService } from '../services/verificationService';
import { contactService } from '../services/contactService';
import { useNotification } from '../context/NotificationContext';
import { isValidEmail } from '../utils/validators';
import confetti from 'canvas-confetti';

const EmailVerificationPage = () => {
  const navigate = useNavigate();
  const { success, error, warning, info } = useNotification();
  const fileInputRef = useRef(null);

  // Upload & Verification States
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [progress, setProgress] = useState(0);

  // Verification Results
  const [analysisResult, setAnalysisResult] = useState(null);
  const [results, setResults] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());

  // Approval Toggles
  const [includeRoleBased, setIncludeRoleBased] = useState(false);
  const [includeRisky, setIncludeRisky] = useState(false);
  const [includeCatchAll, setIncludeCatchAll] = useState(false);

  // Category selection (isolates Real Estate, Video Editing, or Custom lists)
  const [selectedCategory, setSelectedCategory] = useState('Real Estate');
  const [customCategory, setCustomCategory] = useState('');
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const activeCategory = isCustomCategory ? (customCategory.trim() || 'General') : selectedCategory;

  // Group Assignment
  const [groups, setGroups] = useState([]);
  const [selectedGroup, setSelectedGroup] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [isCreatingNewGroup, setIsCreatingNewGroup] = useState(false);

  // Inline Row Editing
  const [editingRowId, setEditingRowId] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', email: '', company: '' });

  // Table Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All'); // 'All' | 'Valid' | 'Invalid' | 'Risky' | 'Role-Based' | 'Duplicate' | 'Unknown'

  // Import Action State
  const [importing, setImporting] = useState(false);
  const [importComplete, setImportComplete] = useState(false);
  const [importReport, setImportReport] = useState(null);

  // Quick Single Verifier Modal
  const [singleEmail, setSingleEmail] = useState('');
  const [singleResult, setSingleResult] = useState(null);
  const [checkingSingle, setCheckingSingle] = useState(false);

  // Load Groups
  useEffect(() => {
    const fetchGroups = async () => {
      try {
        const res = await contactService.getGroups();
        setGroups(res.groups || []);
      } catch (err) {
        console.error('Failed to load groups:', err);
      }
    };
    fetchGroups();
  }, []);

  // Drag and Drop
  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processSelectedFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      processSelectedFile(e.target.files[0]);
    }
  };

  const processSelectedFile = async (uploadedFile) => {
    const validExtensions = ['.xlsx', '.xls', '.csv'];
    const lower = uploadedFile.name.toLowerCase();
    const isValidExt = validExtensions.some((ext) => lower.endsWith(ext));

    if (!isValidExt) {
      error('Invalid file format. Please upload an Excel (.xlsx, .xls) or CSV (.csv) file.');
      return;
    }

    setFile(uploadedFile);
    setProgress(20);
    setVerifying(true);
    setImportComplete(false);
    setImportReport(null);

    const formData = new FormData();
    formData.append('file', uploadedFile);

    try {
      setProgress(50);
      const res = await verificationService.analyzeFile(formData);
      setProgress(100);

      setAnalysisResult(res);
      setResults(res.results || []);

      // Pre-select all Valid emails by default (Strict rule: exclude Invalid, Risky, Duplicate)
      const validSet = new Set();
      (res.results || []).forEach((r) => {
        if (r.status === 'Valid') {
          validSet.add(r.id);
        }
      });
      setSelectedIds(validSet);

      success(`Analyzed ${res.totalRows || 0} emails: ${res.summary?.valid || 0} verified as deliverable.`);
    } catch (err) {
      error(err.response?.data?.message || 'Failed to verify spreadsheet emails.');
      setFile(null);
    } finally {
      setVerifying(false);
    }
  };

  // Toggle selection for a single row
  const handleToggleRow = (id, rowStatus) => {
    if (rowStatus === 'Invalid') {
      warning('Invalid emails cannot be selected for import.');
      return;
    }
    if (rowStatus === 'Duplicate') {
      warning('Duplicate emails cannot be imported again.');
      return;
    }

    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Select All Valid and focus Valid tab
  const handleSelectAllValid = () => {
    const validRows = results.filter((r) => r.status === 'Valid');
    setStatusFilter('Valid');
    if (validRows.length === 0) {
      warning('No confirmed Valid emails found in this file.');
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      validRows.forEach((r) => next.add(r.id));
      return next;
    });
    info(`Selected all ${validRows.length} verified Valid emails.`);
  };

  // Remove Non-Valid Emails from results
  const handleRemoveNonValid = () => {
    const onlyValid = results.filter((r) => r.status === 'Valid');
    const removedCount = results.length - onlyValid.length;
    if (removedCount === 0) {
      info('All current contacts in the verification list are already Valid.');
      return;
    }
    setResults(onlyValid);
    setSelectedIds(new Set(onlyValid.map((r) => r.id)));
    success(`Removed ${removedCount} non-valid email(s). Only verified Valid emails remain.`);
  };

  // Toggle Role-Based Approval
  const handleToggleIncludeRoleBased = () => {
    const newSetting = !includeRoleBased;
    setIncludeRoleBased(newSetting);

    setSelectedIds((prev) => {
      const next = new Set(prev);
      results.forEach((r) => {
        if (r.status === 'Role-Based') {
          if (newSetting) next.add(r.id);
          else next.delete(r.id);
        }
      });
      return next;
    });

    if (newSetting) info('Role-based generic addresses (info@, support@) included for import.');
    else info('Role-based addresses excluded.');
  };

  // Toggle Risky Review/Unlock
  const handleToggleIncludeRisky = () => {
    const newSetting = !includeRisky;
    setIncludeRisky(newSetting);

    setSelectedIds((prev) => {
      const next = new Set(prev);
      results.forEach((r) => {
        if (r.status === 'Risky') {
          if (newSetting) next.add(r.id);
          else next.delete(r.id);
        }
      });
      return next;
    });

    if (newSetting) warning('Risky addresses unlocked. Review carefully before sending campaigns.');
    else info('Risky addresses excluded from import.');
  };

  // Toggle Catch-All Approval
  const handleToggleIncludeCatchAll = () => {
    const newSetting = !includeCatchAll;
    setIncludeCatchAll(newSetting);

    setSelectedIds((prev) => {
      const next = new Set(prev);
      results.forEach((r) => {
        if (r.status === 'Catch-All') {
          if (newSetting) next.add(r.id);
          else next.delete(r.id);
        }
      });
      return next;
    });

    if (newSetting) warning('Catch-All addresses unlocked. Some mailboxes may bounce if non-existent.');
    else info('Catch-All addresses excluded from import.');
  };

  // Download Report
  const handleDownloadReport = async (format = 'xlsx') => {
    if (!results || results.length === 0) {
      error('No verification results available to download.');
      return;
    }
    const cleanFilename = (file?.name || 'Email_Verification_Report').replace(/\.[^/.]+$/, '');
    try {
      await verificationService.downloadReport(results, format, `${cleanFilename}_Verified`);
      success(`Downloaded verification report (${format.toUpperCase()})`);
    } catch (err) {
      error(err.message || 'Failed to download verification report.');
    }
  };

  // Confirm Import
  const handleConfirmImport = async () => {
    const selectedContacts = results
      .filter((r) => selectedIds.has(r.id))
      .map((r) => ({ ...r, selected: true }));

    if (selectedContacts.length === 0) {
      error('No eligible emails selected for import.');
      return;
    }

    const targetGroup = isCreatingNewGroup ? newGroupName.trim() : selectedGroup;

    setImporting(true);
    try {
      const res = await verificationService.confirmImport({
        contacts: selectedContacts,
        group: targetGroup || activeCategory,
        category: activeCategory,
        filename: file?.name || 'Smart Verified Spreadsheet',
        includeRoleBased,
        includeRisky,
        includeCatchAll
      });

      setImportReport(res);
      setImportComplete(true);
      confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
      success(res.message || 'Contacts imported successfully into MailFlow!');
    } catch (err) {
      error(err.response?.data?.message || 'Failed to complete contact import.');
    } finally {
      setImporting(false);
    }
  };

  // Quick Single Verifier
  const handleQuickVerifySingle = async (e) => {
    e.preventDefault();
    if (!singleEmail.trim()) return;

    setCheckingSingle(true);
    setSingleResult(null);
    try {
      const res = await verificationService.verifySingle({ email: singleEmail.trim() });
      setSingleResult(res);
    } catch (err) {
      error(err.response?.data?.message || 'Verification check failed.');
    } finally {
      setCheckingSingle(false);
    }
  };

  const resetUpload = () => {
    setFile(null);
    setAnalysisResult(null);
    setResults([]);
    setSelectedIds(new Set());
    setImportComplete(false);
    setImportReport(null);
    setProgress(0);
    setIncludeRoleBased(false);
    setIncludeRisky(false);
    setIncludeCatchAll(false);
    setEditingRowId(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Inline Row Edit & Delete Handlers
  const handleStartEdit = (row) => {
    setEditingRowId(row.id);
    setEditForm({
      name: row.name || '',
      email: row.email || '',
      company: row.company || ''
    });
  };

  const handleSaveEdit = (rowId) => {
    const trimmedEmail = editForm.email.trim().toLowerCase();
    const validSyntax = isValidEmail(trimmedEmail);

    setResults((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        let nextStatus = r.status;
        let nextReason = r.reason;
        if (!validSyntax) {
          nextStatus = 'Invalid';
          nextReason = 'Invalid email syntax';
        } else if (trimmedEmail !== String(r.email || '').toLowerCase() && r.status === 'Invalid') {
          nextStatus = 'Unknown';
          nextReason = 'Edited email — syntax valid, mailbox unverified';
        }
        return {
          ...r,
          name: editForm.name.trim(),
          email: trimmedEmail || editForm.email.trim(),
          company: editForm.company.trim(),
          syntax: validSyntax ? 'valid' : 'invalid',
          status: nextStatus,
          reason: nextReason
        };
      })
    );

    if (!validSyntax) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(rowId);
        return next;
      });
    }
    setEditingRowId(null);
  };

  const handleDeleteRow = (rowId) => {
    setResults((prev) => prev.filter((r) => r.id !== rowId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(rowId);
      return next;
    });
  };

  // Filtered Results
  const filteredResults = results.filter((r) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !q ||
      r.name?.toLowerCase().includes(q) ||
      r.email?.toLowerCase().includes(q) ||
      r.company?.toLowerCase().includes(q) ||
      r.reason?.toLowerCase().includes(q);

    if (!matchesSearch) return false;

    if (statusFilter === 'All') return true;
    return String(r.status || '').toLowerCase() === statusFilter.toLowerCase();
  });

  // Selectable rows within the currently filtered view
  const selectableFilteredRows = filteredResults.filter(
    (r) => r.status !== 'Invalid' && r.status !== 'Duplicate'
  );
  const isAllFilteredSelected =
    selectableFilteredRows.length > 0 &&
    selectableFilteredRows.every((r) => selectedIds.has(r.id));

  const handleToggleSelectAllVisible = () => {
    if (selectableFilteredRows.length === 0) {
      warning('No selectable emails in the current filter view (Invalid & Duplicate emails cannot be imported).');
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (isAllFilteredSelected) {
        selectableFilteredRows.forEach((r) => next.delete(r.id));
      } else {
        selectableFilteredRows.forEach((r) => next.add(r.id));
      }
      return next;
    });
  };

  // Live summary computed directly from current results (stays accurate after removals)
  const summary = results.length > 0 || analysisResult
    ? {
        total: results.length,
        valid: results.filter((v) => v.status === 'Valid').length,
        invalid: results.filter((v) => v.status === 'Invalid').length,
        risky: results.filter((v) => v.status === 'Risky').length,
        roleBased: results.filter((v) => v.status === 'Role-Based').length,
        catchAll: results.filter((v) => v.status === 'Catch-All').length,
        duplicate: results.filter((v) => v.status === 'Duplicate').length,
        unknown: results.filter((v) => v.status === 'Unknown').length
      }
    : {
        total: 0,
        valid: 0,
        invalid: 0,
        risky: 0,
        roleBased: 0,
        catchAll: 0,
        duplicate: 0,
        unknown: 0
      };

  // Helper for Status Badge Styling (Matches exact requirements: Green = Valid, Red = Invalid, Orange = Risky, Purple = Catch-All, Blue = Role-Based, Yellow = Duplicate, Gray = Unknown)
  const renderStatusBadge = (status) => {
    switch (status) {
      case 'Valid':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            Valid
          </span>
        );
      case 'Invalid':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
            <XCircle className="w-3 h-3 text-rose-600" />
            Invalid
          </span>
        );
      case 'Risky':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
            <AlertTriangle className="w-3 h-3 text-amber-600" />
            Risky
          </span>
        );
      case 'Catch-All':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-300">
            <HelpCircle className="w-3 h-3 text-purple-600" />
            Catch-All
          </span>
        );
      case 'Role-Based':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-300">
            <Info className="w-3 h-3 text-blue-600" />
            Role-Based
          </span>
        );
      case 'Duplicate':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-yellow-100 text-yellow-800 border border-yellow-300">
            Duplicate
          </span>
        );
      case 'Unknown':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
            <HelpCircle className="w-3 h-3 text-slate-500" />
            Unknown
          </span>
        );
    }
  };

  // Dedicated Level A-F Audit Badges
  const renderSyntaxBadge = (syntax) => {
    if (syntax === 'valid') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          Valid
        </span>
      );
    }
    if (syntax === 'invalid') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          Invalid
        </span>
      );
    }
    return <span className="text-slate-400 text-[10px] font-mono">N/A</span>;
  };

  const renderDomainBadge = (domain, domainStatus) => {
    if (domain === 'valid' || domainStatus === 'Active') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          Active
        </span>
      );
    }
    if (domain === 'timeout') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
          Timeout
        </span>
      );
    }
    if (domain === 'invalid' || domainStatus === 'Non-Existent') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          NXDOMAIN
        </span>
      );
    }
    return <span className="text-slate-500 text-[10px] font-mono">{domainStatus || domain || 'N/A'}</span>;
  };

  const renderMxBadge = (mx, mxHost, mxRecordStatus) => {
    if (mx === 'valid' || mxHost) {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-mono font-medium text-slate-700 max-w-[140px] truncate" title={mxHost || 'MX OK'}>
          <Server className="w-3 h-3 text-emerald-600 shrink-0" />
          <span className="truncate">{mxHost || 'Verified'}</span>
        </span>
      );
    }
    if (mx === 'null_mx') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          Null MX
        </span>
      );
    }
    if (mx === 'invalid') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          No MX
        </span>
      );
    }
    return <span className="text-slate-400 text-[10px] font-mono">{mxRecordStatus || mx || 'Skipped'}</span>;
  };

  const renderMailboxBadge = (mailbox) => {
    switch (mailbox) {
      case 'deliverable':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
            Deliverable
          </span>
        );
      case 'undeliverable':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
            Undeliverable
          </span>
        );
      case 'catch-all':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-300">
            Catch-All
          </span>
        );
      case 'risky':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
            Risky
          </span>
        );
      case 'unverified':
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-300">
            Unverified
          </span>
        );
      case 'unknown':
      default:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-300">
            Unknown
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-brand-600 to-accent-600 flex items-center justify-center text-white shadow-md shadow-brand-500/20">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Smart Excel Import & Email Verification
              </h1>
              <p className="text-xs sm:text-sm text-slate-500">
                Upload Excel/CSV by category with smart Name/Email/Company column mapping and multi-level mailbox verification before import.
              </p>
            </div>
          </div>
        </div>

        {file && (
          <button
            type="button"
            onClick={resetUpload}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1.5 shadow-sm transition-colors self-start sm:self-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Upload Another File</span>
          </button>
        )}
      </div>

      {/* Category Selection Section */}
      {!file && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Tag className="w-4 h-4 text-brand-600" />
                Step 1: Select Target Email Category for this File
              </span>
              <p className="text-xs text-slate-500 mt-0.5">
                Contacts imported from this spreadsheet are organized strictly under this category and never mixed with other lists.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400 font-medium">Selected Category:</span>
              <span className="text-xs font-extrabold px-3 py-1 rounded-xl bg-brand-50 text-brand-700 border border-brand-200 shadow-xs">
                {activeCategory}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
            <button
              type="button"
              onClick={() => { setSelectedCategory('Real Estate'); setIsCustomCategory(false); }}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                !isCustomCategory && selectedCategory === 'Real Estate'
                  ? 'bg-purple-600 text-white shadow-md shadow-purple-500/20 ring-2 ring-purple-600/20'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <span>Real Estate</span>
            </button>

            <button
              type="button"
              onClick={() => { setSelectedCategory('Video Editing'); setIsCustomCategory(false); }}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                !isCustomCategory && selectedCategory === 'Video Editing'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/20 ring-2 ring-indigo-600/20'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <span>Video Editing</span>
            </button>

            {!isCustomCategory ? (
              <button
                type="button"
                onClick={() => setIsCustomCategory(true)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors"
              >
                + Custom Category
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  placeholder="e.g. E-Commerce, SaaS, Marketing"
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-white border border-brand-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 w-48"
                />
                <button
                  type="button"
                  onClick={() => setIsCustomCategory(false)}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 text-xs font-semibold"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Upload Dropzone Section */}
      {!file && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`lg:col-span-2 border-2 border-dashed rounded-3xl p-10 sm:p-14 text-center cursor-pointer transition-all ${
              isDragging
                ? 'border-brand-500 bg-brand-50/50 scale-[1.01]'
                : 'border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50/50'
            } shadow-card`}
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept=".xlsx,.xls,.csv"
              className="hidden"
            />

            <div className="max-w-md mx-auto space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-brand-50 text-brand-600 flex items-center justify-center mx-auto shadow-inner">
                <Upload className="w-8 h-8" />
              </div>

              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  Upload spreadsheet for pre-import verification
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 mt-1">
                  Supports <span className="font-semibold text-slate-700">.xlsx, .xls, .csv</span>. Unverified addresses will never be directly imported.
                </p>
              </div>

              <button
                type="button"
                className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-md shadow-brand-500/20 transition-all inline-flex items-center gap-2"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Browse Excel or CSV File</span>
              </button>

              <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-500 font-medium">
                <div className="flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  <span>DNS & MX Verifier</span>
                </div>
                <div className="flex items-center justify-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                  <span>Disposable Trap Guard</span>
                </div>
                <div className="flex items-center justify-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-brand-600" />
                  <span>Approval-Gated Import</span>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Single Email Verifier Card */}
          <div className="lg:col-span-1 bg-white p-6 rounded-3xl border border-slate-200/80 shadow-card flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 border-b border-slate-100 pb-3 mb-3">
                <Sparkles className="w-4 h-4 text-accent-600" />
                <span>Quick Single Email Verifier</span>
              </div>
              <p className="text-xs text-slate-500 mb-3">
                Probe any individual email address against live DNS, mail servers, and disposable lists instantly.
              </p>

              <form onSubmit={handleQuickVerifySingle} className="space-y-3">
                <input
                  type="email"
                  placeholder="e.g. name@company.com"
                  value={singleEmail}
                  onChange={(e) => setSingleEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
                <button
                  type="submit"
                  disabled={checkingSingle || !singleEmail.trim()}
                  className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors"
                >
                  {checkingSingle ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                  <span>{checkingSingle ? 'Checking DNS/MX...' : 'Check Address'}</span>
                </button>
              </form>

              {singleResult && (
                <div className="mt-4 p-3 rounded-xl border border-slate-200 bg-slate-50/80 space-y-2.5 text-xs animate-in fade-in duration-150">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700">Final Status:</span>
                    {renderStatusBadge(singleResult.status)}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-200/60 text-[11px]">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Syntax</span>
                      {renderSyntaxBadge(singleResult.syntax)}
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Domain</span>
                      {renderDomainBadge(singleResult.domain, singleResult.domainStatus)}
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">MX Server</span>
                      {renderMxBadge(singleResult.mx, singleResult.mxHost, singleResult.mxRecordStatus)}
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Mailbox</span>
                      {renderMailboxBadge(singleResult.mailbox)}
                    </div>
                  </div>

                  <div className="text-[11px] text-slate-600 pt-1 border-t border-slate-200/60">
                    <span className="font-semibold block text-slate-800">Reason:</span>
                    {singleResult.reason}
                  </div>
                </div>
              )}
            </div>

            <div className="text-[11px] text-slate-400 p-2.5 rounded-xl bg-brand-50/50 border border-brand-100 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-brand-600 shrink-0" />
              <span>Zero-risk passive DNS verification. No spam emails sent.</span>
            </div>
          </div>
        </div>
      )}

      {/* Verifying Progress Bar */}
      {verifying && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-card space-y-3">
          <div className="flex items-center justify-between text-xs font-bold text-slate-800">
            <span className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-brand-600 animate-spin" />
              Executing DNS lookups, MX exchange validation, and disposable email checks...
            </span>
            <span className="text-brand-600 font-mono">{progress}%</span>
          </div>
          <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
            <div
              className="bg-gradient-to-r from-brand-600 to-accent-600 h-2.5 rounded-full transition-all duration-300"
              style={{ width: `${progress}%` }}
            ></div>
          </div>
          <p className="text-[11px] text-slate-400">
            Checking syntax, resolving mail servers via DNS, identifying role-based prefixes, auditing past suppression history...
          </p>
        </div>
      )}

      {/* Results View */}
      {analysisResult && !importComplete && (
        <div className="space-y-6">
          {/* File Badge Banner */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900">{analysisResult.filename}</h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-200">
                    Category: {activeCategory}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-slate-500">
                  <span>Detected Columns:</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-brand-50 text-brand-700 border border-brand-200 font-bold">
                    Email: {analysisResult.detectedColumns?.emailCol || 'Auto-Detected'}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-accent-50 text-accent-700 border border-accent-200 font-bold">
                    Name: {analysisResult.detectedColumns?.nameCol || (analysisResult.detectedColumns?.firstNameCol ? 'Combined First+Last' : 'Auto-Detected')}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-100 text-slate-700 border border-slate-200 font-bold">
                    Company: {analysisResult.detectedColumns?.companyCol || 'Auto-Detected'}
                  </span>
                  {analysisResult.ignoredColumns?.length > 0 && (
                    <span className="text-slate-400">
                      (Ignored: {analysisResult.ignoredColumns.join(', ')})
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Download Report Actions */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadReport('xlsx')}
                className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1.5 shadow-sm transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-emerald-600" />
                <span>Export Report (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadReport('csv')}
                className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1.5 shadow-sm transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-brand-600" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {/* 8 Multi-Level KPI Metric Cards (Click to Filter) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
            <button
              type="button"
              onClick={() => setStatusFilter('All')}
              className={`text-left bg-white p-3.5 rounded-xl border shadow-xs transition-all ${statusFilter === 'All' ? 'border-slate-900 ring-2 ring-slate-900/15' : 'border-slate-200 hover:border-slate-300'}`}
            >
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">Total</span>
              <div className="text-base font-extrabold text-slate-900 mt-0.5">{summary.total}</div>
            </button>

            {/* Valid (Green) */}
            <button
              type="button"
              onClick={() => setStatusFilter('Valid')}
              className={`text-left bg-emerald-50/40 p-3.5 rounded-xl border shadow-xs transition-all ${statusFilter === 'Valid' ? 'border-emerald-600 ring-2 ring-emerald-500/20' : 'border-emerald-200 hover:border-emerald-300'}`}
            >
              <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-700">Valid</span>
              <div className="text-base font-extrabold text-emerald-700 mt-0.5">{summary.valid}</div>
            </button>

            {/* Invalid (Red) */}
            <button
              type="button"
              onClick={() => setStatusFilter('Invalid')}
              className={`text-left bg-rose-50/40 p-3.5 rounded-xl border shadow-xs transition-all ${statusFilter === 'Invalid' ? 'border-rose-600 ring-2 ring-rose-500/20' : 'border-rose-200 hover:border-rose-300'}`}
            >
              <span className="text-[10px] uppercase font-bold tracking-wider text-rose-700">Invalid</span>
              <div className="text-base font-extrabold text-rose-700 mt-0.5">{summary.invalid}</div>
            </button>

            {/* Risky (Orange) */}
            <button
              type="button"
              onClick={() => setStatusFilter('Risky')}
              className={`text-left bg-amber-50/40 p-3.5 rounded-xl border shadow-xs transition-all ${statusFilter === 'Risky' ? 'border-amber-600 ring-2 ring-amber-500/20' : 'border-amber-200 hover:border-amber-300'}`}
            >
              <span className="text-[10px] uppercase font-bold tracking-wider text-amber-700">Risky</span>
              <div className="text-base font-extrabold text-amber-700 mt-0.5">{summary.risky}</div>
            </button>

            {/* Catch-All (Purple) */}
            <button
              type="button"
              onClick={() => setStatusFilter('Catch-All')}
              className={`text-left bg-purple-50/40 p-3.5 rounded-xl border shadow-xs transition-all ${statusFilter === 'Catch-All' ? 'border-purple-600 ring-2 ring-purple-500/20' : 'border-purple-200 hover:border-purple-300'}`}
            >
              <span className="text-[10px] uppercase font-bold tracking-wider text-purple-700">Catch-All</span>
              <div className="text-base font-extrabold text-purple-700 mt-0.5">{summary.catchAll}</div>
            </button>

            {/* Role-Based (Blue) */}
            <button
              type="button"
              onClick={() => setStatusFilter('Role-Based')}
              className={`text-left bg-blue-50/40 p-3.5 rounded-xl border shadow-xs transition-all ${statusFilter === 'Role-Based' ? 'border-blue-600 ring-2 ring-blue-500/20' : 'border-blue-200 hover:border-blue-300'}`}
            >
              <span className="text-[10px] uppercase font-bold tracking-wider text-blue-700">Role-Based</span>
              <div className="text-base font-extrabold text-blue-700 mt-0.5">{summary.roleBased}</div>
            </button>

            {/* Duplicate (Yellow) */}
            <button
              type="button"
              onClick={() => setStatusFilter('Duplicate')}
              className={`text-left bg-yellow-50/40 p-3.5 rounded-xl border shadow-xs transition-all ${statusFilter === 'Duplicate' ? 'border-yellow-600 ring-2 ring-yellow-500/20' : 'border-yellow-200 hover:border-yellow-300'}`}
            >
              <span className="text-[10px] uppercase font-bold tracking-wider text-yellow-800">Duplicate</span>
              <div className="text-base font-extrabold text-yellow-800 mt-0.5">{summary.duplicate}</div>
            </button>

            {/* Unknown (Gray) */}
            <button
              type="button"
              onClick={() => setStatusFilter('Unknown')}
              className={`text-left bg-slate-50 p-3.5 rounded-xl border shadow-xs transition-all ${statusFilter === 'Unknown' ? 'border-slate-700 ring-2 ring-slate-500/20' : 'border-slate-200 hover:border-slate-300'}`}
            >
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500">Unknown</span>
              <div className="text-base font-extrabold text-slate-700 mt-0.5">{summary.unknown}</div>
            </button>
          </div>

          {/* Contact Import Rules Controls Banner */}
          <div className="bg-gradient-to-r from-slate-900 via-brand-950 to-slate-900 text-white p-5 rounded-2xl shadow-xl border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                  Approval-Gated Contact Import Rules
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Invalid & duplicates are permanently blocked. Unconfirmed mailboxes require explicit review.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAllValid}
                className="px-3 py-1.5 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-semibold hover:bg-emerald-500/30 transition-colors flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Select Valid ({summary.valid})</span>
              </button>

              <button
                type="button"
                onClick={handleToggleIncludeRoleBased}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-1.5 ${
                  includeRoleBased
                    ? 'bg-blue-500 text-white border-blue-400 shadow-sm'
                    : 'bg-blue-500/20 text-blue-300 border-blue-500/30 hover:bg-blue-500/30'
                }`}
              >
                {includeRoleBased ? <Check className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                <span>Role-Based ({summary.roleBased})</span>
              </button>

              <button
                type="button"
                onClick={handleToggleIncludeCatchAll}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-1.5 ${
                  includeCatchAll
                    ? 'bg-purple-600 text-white border-purple-400 shadow-sm'
                    : 'bg-purple-500/20 text-purple-300 border-purple-500/30 hover:bg-purple-500/30'
                }`}
              >
                {includeCatchAll ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>Catch-All ({summary.catchAll})</span>
              </button>

              <button
                type="button"
                onClick={handleToggleIncludeRisky}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-1.5 ${
                  includeRisky
                    ? 'bg-amber-500 text-slate-900 border-amber-400 shadow-sm font-bold'
                    : 'bg-amber-500/20 text-amber-300 border-amber-500/30 hover:bg-amber-500/30'
                }`}
              >
                {includeRisky ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>Review Risky ({summary.risky})</span>
              </button>

              <button
                type="button"
                onClick={handleRemoveNonValid}
                disabled={!results.some((r) => r.status !== 'Valid')}
                className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 border border-rose-500/40 text-xs font-semibold hover:bg-rose-500/30 transition-colors flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
                title="Remove all invalid, risky, duplicate, and unverified emails"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                <span>Remove Non-Valid Emails</span>
              </button>
            </div>
          </div>

          {/* Target Group Assignment Card */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <FolderPlus className="w-4 h-4 text-brand-600" />
                Assign Verified Contacts to Group
              </span>
              <p className="text-xs text-slate-500">
                Segment this verified batch into a specific target contact group.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isCreatingNewGroup ? (
                <>
                  <select
                    value={selectedGroup}
                    onChange={(e) => setSelectedGroup(e.target.value)}
                    className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  >
                    <option value="">No Group (General Audience)</option>
                    {groups.map((g) => (
                      <option key={g._id || g.name} value={g.name}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setIsCreatingNewGroup(true)}
                    className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors"
                  >
                    + New Group
                  </button>
                </>
              ) : (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    placeholder="e.g. Q4 Verified Prospects"
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                  <button
                    type="button"
                    onClick={() => setIsCreatingNewGroup(false)}
                    className="px-2.5 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs font-semibold hover:bg-slate-200"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Detailed Verification Results Table */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-card overflow-hidden">
            {/* Toolbar */}
            <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/50">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-900">
                  Verification Records Audit Table
                </span>
                <span className="text-[11px] text-slate-400 font-mono">
                  ({filteredResults.length} matching rows • {selectedIds.size} selected for import)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Search */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search email, name, MX..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 w-48"
                  />
                </div>

                {/* Status Tabs */}
                <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 text-xs overflow-x-auto">
                  {[
                    { key: 'All', count: summary.total },
                    { key: 'Valid', count: summary.valid },
                    { key: 'Invalid', count: summary.invalid },
                    { key: 'Risky', count: summary.risky },
                    { key: 'Catch-All', count: summary.catchAll },
                    { key: 'Role-Based', count: summary.roleBased },
                    { key: 'Unknown', count: summary.unknown },
                    { key: 'Duplicate', count: summary.duplicate }
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setStatusFilter(tab.key)}
                      className={`px-2.5 py-1 rounded-lg font-semibold whitespace-nowrap transition-colors flex items-center gap-1 ${
                        statusFilter === tab.key
                          ? 'bg-brand-600 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span>{tab.key}</span>
                      <span className={`text-[10px] font-mono ${statusFilter === tab.key ? 'text-white/80' : 'text-slate-400'}`}>
                        ({tab.count})
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {summary.valid === 0 && summary.unknown > 0 && statusFilter === 'Valid' && (
              <div className="mx-4 mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <strong>0 confirmed Valid rows:</strong> Your host/network blocked outbound SMTP port 25 probes or no external verification API key is set, so {summary.unknown} MX-verified email(s) are marked <strong>Unknown</strong>.
                </div>
                <button
                  type="button"
                  onClick={() => setStatusFilter('Unknown')}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 shrink-0 text-[11px]"
                >
                  View Unknown ({summary.unknown})
                </button>
              </div>
            )}

            {/* Table */}
            <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50/90 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-3 w-8">
                      <input
                        type="checkbox"
                        disabled={selectableFilteredRows.length === 0}
                        checked={isAllFilteredSelected}
                        onChange={handleToggleSelectAllVisible}
                        title={
                          selectableFilteredRows.length === 0
                            ? 'No selectable emails in current filter'
                            : isAllFilteredSelected
                            ? `Deselect all ${selectableFilteredRows.length} visible emails`
                            : `Select all ${selectableFilteredRows.length} visible emails`
                        }
                        className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 disabled:opacity-40 cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-2.5">#</th>
                    <th className="py-2.5 px-3">Email Address</th>
                    <th className="py-2.5 px-3">Contact / Company</th>
                    <th className="py-2.5 px-3">Syntax</th>
                    <th className="py-2.5 px-3">Domain</th>
                    <th className="py-2.5 px-3">MX</th>
                    <th className="py-2.5 px-3">Mailbox</th>
                    <th className="py-2.5 px-3">Final Status</th>
                    <th className="py-2.5 px-3">Reason</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredResults.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-8 text-center text-slate-400">
                        No verification records match your filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredResults.map((row, idx) => {
                      const isChecked = selectedIds.has(row.id);
                      const isEditing = editingRowId === row.id;
                      const isSelectable = row.status !== 'Invalid' && row.status !== 'Duplicate';

                      return (
                        <tr
                          key={row.id || idx}
                          onClick={() => !isEditing && isSelectable && handleToggleRow(row.id, row.status)}
                          className={`hover:bg-slate-50/80 transition-colors ${!isEditing ? 'cursor-pointer' : ''} ${
                            isChecked ? 'bg-brand-50/30' : ''
                          } ${row.status === 'Invalid' ? 'bg-rose-50/20 opacity-75' : ''}`}
                        >
                          <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              disabled={!isSelectable || isEditing}
                              checked={isChecked}
                              onChange={() => handleToggleRow(row.id, row.status)}
                              className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 disabled:opacity-30"
                            />
                          </td>

                          <td className="py-2.5 px-2.5 font-mono text-[11px] text-slate-400">
                            {idx + 1}
                          </td>

                          {/* Email Address */}
                          <td className="py-2.5 px-3 font-mono font-medium" onClick={(e) => isEditing && e.stopPropagation()}>
                            {isEditing ? (
                              <input
                                type="email"
                                value={editForm.email}
                                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                                className="px-2 py-1 text-xs border border-brand-300 rounded focus:outline-none w-44"
                              />
                            ) : (
                              <span className={row.status === 'Invalid' ? 'text-rose-600 line-through' : 'text-slate-900 font-semibold'}>
                                {row.email}
                              </span>
                            )}
                          </td>

                          {/* Contact Name & Company */}
                          <td className="py-2.5 px-3 text-slate-600" onClick={(e) => isEditing && e.stopPropagation()}>
                            {isEditing ? (
                              <div className="space-y-1">
                                <input
                                  type="text"
                                  placeholder="Contact Name"
                                  value={editForm.name}
                                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                                  className="px-2 py-1 text-xs border border-brand-300 rounded focus:outline-none w-36 block"
                                />
                                <input
                                  type="text"
                                  placeholder="Company"
                                  value={editForm.company}
                                  onChange={(e) => setEditForm({ ...editForm, company: e.target.value })}
                                  className="px-2 py-1 text-[11px] border border-slate-300 rounded focus:outline-none w-36 block"
                                />
                              </div>
                            ) : (
                              <>
                                <div className="font-semibold text-slate-800">
                                  {row.name || <span className="text-slate-300 italic font-normal">No Name</span>}
                                </div>
                                {row.company && (
                                  <div className="text-[10px] text-slate-400 truncate max-w-[120px]">
                                    {row.company}
                                  </div>
                                )}
                              </>
                            )}
                          </td>

                          {/* Level A: Syntax */}
                          <td className="py-2.5 px-3">
                            {renderSyntaxBadge(row.syntax)}
                          </td>

                          {/* Level B: Domain */}
                          <td className="py-2.5 px-3">
                            {renderDomainBadge(row.domain, row.domainStatus)}
                          </td>

                          {/* Level C: MX Record */}
                          <td className="py-2.5 px-3">
                            {renderMxBadge(row.mx, row.mxHost, row.mxRecordStatus)}
                          </td>

                          {/* Level F: Mailbox Verification */}
                          <td className="py-2.5 px-3">
                            {renderMailboxBadge(row.mailbox)}
                          </td>

                          {/* Final Verification Status */}
                          <td className="py-2.5 px-3">
                            {renderStatusBadge(row.status)}
                          </td>

                          {/* Verification Reason */}
                          <td className="py-2.5 px-3 text-slate-600 max-w-xs truncate" title={row.reason}>
                            <span className="text-[11px]">{row.reason}</span>
                          </td>

                          {/* Inline Row Actions */}
                          <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                            {isEditing ? (
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleSaveEdit(row.id)}
                                  className="p-1 rounded bg-emerald-100 text-emerald-700 hover:bg-emerald-200"
                                  title="Save row"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingRowId(null)}
                                  className="p-1 rounded bg-slate-100 text-slate-600 hover:bg-slate-200"
                                  title="Cancel"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleStartEdit(row)}
                                  className="p-1 rounded text-slate-400 hover:text-brand-600 hover:bg-brand-50"
                                  title="Edit contact"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRow(row.id)}
                                  className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                  title="Remove row"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Bottom Confirmation Bar */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                Selected <span className="font-extrabold text-brand-600">{selectedIds.size}</span> approved emails for import into MongoDB.
                {summary.invalid > 0 && (
                  <span className="text-rose-600 ml-2">({summary.invalid} invalid emails protected from entering audience).</span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetUpload}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-100 transition-colors"
                >
                  Discard
                </button>

                <button
                  type="button"
                  disabled={importing || selectedIds.size === 0}
                  onClick={handleConfirmImport}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-accent-600 text-white text-xs font-bold hover:from-brand-700 hover:to-accent-700 shadow-md shadow-brand-500/20 disabled:opacity-50 flex items-center gap-2 transition-all"
                >
                  {importing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>{importing ? 'Importing Approved Contacts...' : `Confirm Import (${selectedIds.size})`}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Success Modal / Banner */}
      {importComplete && importReport && (
        <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-xl max-w-xl mx-auto text-center space-y-4 animate-in fade-in zoom-in-95 duration-200">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-inner">
            <CheckCircle2 className="w-10 h-10" />
          </div>

          <div>
            <h2 className="text-xl font-extrabold text-slate-900">Verified Contacts Imported!</h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              {importReport.message}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 p-4 bg-slate-50 rounded-2xl border border-slate-200 text-xs text-left">
            <div>
              <span className="text-slate-400 block">Imported Contacts:</span>
              <span className="text-base font-extrabold text-emerald-600">
                {importReport.importedCount || 0} Verified
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Excluded / Blocked:</span>
              <span className="text-base font-extrabold text-rose-600">
                {importReport.skippedCount || 0} Ineligible
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate('/contacts')}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-md shadow-brand-500/20 transition-all flex items-center justify-center gap-2"
            >
              <Users className="w-4 h-4" />
              <span>View Contacts Directory</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/campaigns/new')}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-all flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4 text-accent-600" />
              <span>Create Campaign</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default EmailVerificationPage;
