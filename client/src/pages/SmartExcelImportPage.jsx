import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  Trash2,
  Edit2,
  Users,
  Search,
  Filter,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
  FolderPlus,
  Table,
  Tag,
  Check,
  X
} from 'lucide-react';
import { smartImportService } from '../services/smartImportService';
import { contactService } from '../services/contactService';
import { useNotification } from '../context/NotificationContext';
import confetti from 'canvas-confetti';

const SmartExcelImportPage = () => {
  const navigate = useNavigate();
  const { success, error, warning, info } = useNotification();
  const fileInputRef = useRef(null);

  // Upload state
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Category state (Real Estate, Video Editing, or Custom)
  const [selectedCategory, setSelectedCategory] = useState('Real Estate');
  const [customCategory, setCustomCategory] = useState('');
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const activeCategory = isCustomCategory ? (customCategory.trim() || 'General') : selectedCategory;

  // Extracted Data & Analysis
  const [analysisResult, setAnalysisResult] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [groups, setGroups] = useState([]);
  const [selectedGroup, setSelectedGroup] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [isCreatingNewGroup, setIsCreatingNewGroup] = useState(false);

  // Preview filtering & search
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('all'); // 'all' | 'valid' | 'unknown' | 'duplicates' | 'issues'

  // Inline editing row
  const [editingRowId, setEditingRowId] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', email: '', company: '' });

  // Confirmation state
  const [importing, setImporting] = useState(false);
  const [importComplete, setImportComplete] = useState(false);
  const [finalReport, setFinalReport] = useState(null);

  // Fetch groups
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

  // Handle Drag & Drop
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
    const lowerName = uploadedFile.name.toLowerCase();
    const isValidExt = validExtensions.some((ext) => lowerName.endsWith(ext));

    if (!isValidExt) {
      error('Invalid file format. Please upload an Excel (.xlsx, .xls) or CSV (.csv) file.');
      return;
    }

    setFile(uploadedFile);
    setUploadProgress(20);
    setAnalyzing(true);
    setImportComplete(false);
    setFinalReport(null);

    const formData = new FormData();
    formData.append('file', uploadedFile);

    try {
      setUploadProgress(50);
      const res = await smartImportService.analyzeUpload(formData);
      setUploadProgress(100);
      setAnalysisResult(res);
      const extracted = res.contacts || [];
      setContacts(extracted);

      // Pre-select all confirmed Valid emails by default
      const validSet = new Set();
      extracted.forEach((c) => {
        if ((c.status === 'Valid' || c.status === 'Role-Based') && !c.isDuplicateInFile) {
          validSet.add(c.id);
        }
      });
      setSelectedIds(validSet);

      success(`Analysis complete: ${res.summary?.totalRows || 0} rows analyzed with smart column detection.`);
    } catch (err) {
      error(err.response?.data?.message || 'Failed to extract data from spreadsheet.');
      setFile(null);
    } finally {
      setAnalyzing(false);
    }
  };

  // Inline Row Edit handlers
  const handleStartEdit = (contact) => {
    setEditingRowId(contact.id);
    setEditForm({
      name: contact.name || '',
      email: contact.email || '',
      company: contact.company || ''
    });
  };

  const handleSaveEdit = (contactId) => {
    const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;
    const isValidEmail = EMAIL_REGEX.test(editForm.email.trim());

    setContacts((prev) =>
      prev.map((c) => {
        if (c.id === contactId) {
          const updatedStatus = isValidEmail ? (c.isDuplicateInFile ? 'Duplicate' : 'Valid') : 'Invalid';
          return {
            ...c,
            name: editForm.name.trim(),
            email: editForm.email.trim(),
            company: editForm.company.trim(),
            isValid: isValidEmail && !c.isDuplicateInFile,
            isValidEmail,
            hasMissingName: !editForm.name.trim(),
            hasMissingCompany: !editForm.company.trim(),
            status: updatedStatus
          };
        }
        return c;
      })
    );
    if (!isValidEmail) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(contactId);
        return next;
      });
    }
    setEditingRowId(null);
  };

  const handleCancelEdit = () => {
    setEditingRowId(null);
  };

  const handleDeleteRow = (contactId) => {
    setContacts((prev) => prev.filter((c) => c.id !== contactId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(contactId);
      return next;
    });
  };

  // Toggle selection for a single row
  const handleToggleRow = (contact) => {
    if (contact.status === 'Invalid') {
      warning('Invalid emails cannot be selected for import.');
      return;
    }
    if (contact.isDuplicateInFile || contact.status === 'Duplicate') {
      warning('Duplicate emails in the same file cannot be imported twice.');
      return;
    }

    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(contact.id)) next.delete(contact.id);
      else next.add(contact.id);
      return next;
    });
  };

  // Select All Valid and show Valid tab
  const handleSelectAllValid = () => {
    const validContacts = contacts.filter((c) => (c.status === 'Valid' || c.status === 'Role-Based') && !c.isDuplicateInFile);
    setFilterType('valid');
    if (validContacts.length === 0) {
      warning('No confirmed Valid emails found in this spreadsheet.');
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      validContacts.forEach((c) => next.add(c.id));
      return next;
    });
    info(`Selected all ${validContacts.length} valid email(s).`);
  };

  // Remove all non-valid emails with one click
  const handleRemoveInvalid = () => {
    const onlyValid = contacts.filter((c) => c.status === 'Valid' || c.status === 'Role-Based');
    const removedCount = contacts.length - onlyValid.length;
    if (removedCount === 0) {
      info('All current contacts in the table are already verified valid emails.');
      return;
    }
    setContacts(onlyValid);
    setSelectedIds(new Set(onlyValid.filter((c) => !c.isDuplicateInFile).map((c) => c.id)));
    success(`Removed ${removedCount} non-valid email(s). Only verified deliverable emails remain.`);
  };

  // Filter & Search Contacts
  const filteredContacts = contacts.filter((c) => {
    // Search
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !q ||
      c.name?.toLowerCase().includes(q) ||
      c.email?.toLowerCase().includes(q) ||
      c.company?.toLowerCase().includes(q);

    if (!matchesSearch) return false;

    // Filter type
    if (filterType === 'valid') return c.status === 'Valid' || c.status === 'Role-Based';
    if (filterType === 'unknown') return c.status === 'Unknown' || c.status === 'Catch-All' || c.status === 'Risky';
    if (filterType === 'duplicates') return c.isDuplicate || c.status === 'Duplicate';
    if (filterType === 'issues') return c.status === 'Invalid';
    return true;
  });

  const selectableFilteredContacts = filteredContacts.filter(
    (c) => c.status !== 'Invalid' && !c.isDuplicateInFile && c.status !== 'Duplicate'
  );
  const isAllFilteredSelected =
    selectableFilteredContacts.length > 0 &&
    selectableFilteredContacts.every((c) => selectedIds.has(c.id));

  const handleToggleSelectAllVisible = () => {
    if (selectableFilteredContacts.length === 0) {
      warning('No selectable emails in the current filter view (Invalid & Duplicate emails are blocked).');
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (isAllFilteredSelected) {
        selectableFilteredContacts.forEach((c) => next.delete(c.id));
      } else {
        selectableFilteredContacts.forEach((c) => next.add(c.id));
      }
      return next;
    });
  };

  // Confirm Import (Imports selected non-invalid contacts)
  const handleConfirmImport = async () => {
    const selectedContactsToImport = contacts
      .filter((c) => selectedIds.has(c.id) && c.status !== 'Invalid' && !c.isDuplicateInFile && c.email)
      .map((c) => ({ ...c, selected: true }));

    if (selectedContactsToImport.length === 0) {
      error('Please select at least one valid or deliverable contact using the checkboxes before importing.');
      return;
    }

    const targetGroup = isCreatingNewGroup ? newGroupName.trim() : selectedGroup;

    setImporting(true);
    try {
      const res = await smartImportService.confirmImport({
        contacts: selectedContactsToImport,
        group: targetGroup || activeCategory,
        category: activeCategory,
        filename: file?.name || 'Smart Excel Import'
      });

      setFinalReport(res);
      setImportComplete(true);
      confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
      success(res.message || 'Contacts imported successfully into MailFlow!');
    } catch (err) {
      error(err.response?.data?.message || 'Failed to complete contact import.');
    } finally {
      setImporting(false);
    }
  };

  const resetUpload = () => {
    setFile(null);
    setAnalysisResult(null);
    setContacts([]);
    setSelectedIds(new Set());
    setImportComplete(false);
    setFinalReport(null);
    setUploadProgress(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const summary = analysisResult?.summary || {
    totalRows: 0,
    validEmails: 0,
    duplicateEmails: 0,
    invalidEmails: 0,
    missingNames: 0,
    missingCompanyNames: 0,
    successfullyExtracted: 0
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-brand-600 to-accent-600 flex items-center justify-center text-white shadow-md shadow-brand-500/20">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Smart Excel Contact Extraction
              </h1>
              <p className="text-xs sm:text-sm text-slate-500">
                Upload any Excel or CSV spreadsheet. MailFlow automatically isolates Name, Email, and Company while filtering out unneeded fields.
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

      {/* Category Selection Section (Requirement 1 & 3) */}
      {!file && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Tag className="w-4 h-4 text-brand-600" />
                Step 1: Select Target Email Category for this File
              </span>
              <p className="text-xs text-slate-500 mt-0.5">
                Emails uploaded under this category are kept completely separate and never mixed with other categories.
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
              <span>🏢 Real Estate</span>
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
              <span>🎬 Video Editing</span>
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

      {/* Upload Dropzone Section (Shown if no file or reset) */}
      {!file && (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-3xl p-10 sm:p-14 text-center cursor-pointer transition-all ${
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
                Drag and drop your spreadsheet here
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">
                Supports Microsoft Excel (<span className="font-semibold text-slate-700">.xlsx, .xls</span>) and Comma-Separated Values (<span className="font-semibold text-slate-700">.csv</span>).
              </p>
            </div>

            <button
              type="button"
              className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-md shadow-brand-500/20 transition-all inline-flex items-center gap-2"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Browse Computer</span>
            </button>

            {/* Smart Detection Features Pill List */}
            <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-500 font-medium">
              <div className="flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                <span>Auto Column Mapping</span>
              </div>
              <div className="flex items-center justify-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-brand-600" />
                <span>Extracts ONLY Name, Email, Company</span>
              </div>
              <div className="flex items-center justify-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-accent-600" />
                <span>Duplicate & Syntax Guard</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Uploading / Analyzing Progress Indicator */}
      {analyzing && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-card space-y-3">
          <div className="flex items-center justify-between text-xs font-bold text-slate-800">
            <span className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-brand-600 animate-spin" />
              Analyzing spreadsheet structure & extracting relevant columns...
            </span>
            <span className="text-brand-600 font-mono">{uploadProgress}%</span>
          </div>
          <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
            <div
              className="bg-gradient-to-r from-brand-600 to-accent-600 h-2.5 rounded-full transition-all duration-300"
              style={{ width: `${uploadProgress}%` }}
            ></div>
          </div>
          <p className="text-[11px] text-slate-400">
            Checking email syntax, checking duplicates in file & database, ignoring phone numbers and unnecessary columns...
          </p>
        </div>
      )}

      {/* Analysis Results View */}
      {analysisResult && !importComplete && (
        <div className="space-y-6">
          {/* File & Column Detection Badge Banner */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">{analysisResult.filename}</h3>
                <div className="flex flex-wrap items-center gap-2 mt-0.5">
                  <span className="text-[11px] text-slate-500">Detected Columns:</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-brand-50 text-brand-700 border border-brand-200 font-bold">
                    Email: {analysisResult.detectedColumns?.emailCol || 'Auto-Detected'}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-accent-50 text-accent-700 border border-accent-200 font-bold">
                    Name: {analysisResult.detectedColumns?.nameCol || (analysisResult.detectedColumns?.firstNameCol ? 'Combined First+Last' : 'Auto-Detected')}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-100 text-slate-700 border border-slate-200 font-bold">
                    Company: {analysisResult.detectedColumns?.companyCol || 'Auto-Detected'}
                  </span>
                </div>
              </div>
            </div>

            {/* Ignored Columns Indicator */}
            {analysisResult.ignoredColumns && analysisResult.ignoredColumns.length > 0 && (
              <div className="text-[11px] bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-slate-500 max-w-sm">
                <span className="font-bold text-slate-700 block">Excluded Irrelevant Columns:</span>
                <span className="font-mono text-[10px] text-slate-400">
                  {analysisResult.ignoredColumns.join(', ')}
                </span>
              </div>
            )}
          </div>

          {/* KPI Summary Metric Cards (Click to Filter) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
            <button
              type="button"
              onClick={() => setFilterType('all')}
              className={`text-left bg-white p-4 rounded-xl border shadow-xs transition-all ${filterType === 'all' ? 'border-slate-800 ring-2 ring-slate-900/10' : 'border-slate-200 hover:border-slate-300'}`}
            >
              <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">Total Uploaded</span>
              <div className="text-lg font-extrabold text-slate-900 mt-0.5">{summary.totalRows}</div>
            </button>

            <div className="bg-white p-4 rounded-xl border border-blue-200 shadow-xs bg-blue-50/20">
              <span className="text-[10px] uppercase font-bold tracking-wider text-blue-600">New Emails</span>
              <div className="text-lg font-extrabold text-blue-700 mt-0.5">
                {summary.newEmails !== undefined ? summary.newEmails : Math.max(0, summary.validEmails - summary.duplicateEmails)}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setFilterType('valid')}
              className={`text-left bg-white p-4 rounded-xl border shadow-xs bg-emerald-50/20 transition-all ${filterType === 'valid' ? 'border-emerald-600 ring-2 ring-emerald-500/20' : 'border-emerald-200 hover:border-emerald-300'}`}
            >
              <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-600">Valid Mailboxes</span>
              <div className="text-lg font-extrabold text-emerald-700 mt-0.5">{summary.validEmails}</div>
            </button>

            <button
              type="button"
              onClick={() => setFilterType('duplicates')}
              className={`text-left bg-white p-4 rounded-xl border shadow-xs bg-amber-50/20 transition-all ${filterType === 'duplicates' ? 'border-amber-600 ring-2 ring-amber-500/20' : 'border-amber-200 hover:border-amber-300'}`}
            >
              <span className="text-[10px] uppercase font-bold tracking-wider text-amber-600">Duplicates</span>
              <div className="text-lg font-extrabold text-amber-700 mt-0.5">{summary.duplicateEmails}</div>
            </button>

            <button
              type="button"
              onClick={() => setFilterType('issues')}
              className={`text-left bg-white p-4 rounded-xl border shadow-xs bg-rose-50/20 transition-all ${filterType === 'issues' ? 'border-rose-600 ring-2 ring-rose-500/20' : 'border-rose-200 hover:border-rose-300'}`}
            >
              <span className="text-[10px] uppercase font-bold tracking-wider text-rose-600">Invalid Emails</span>
              <div className="text-lg font-extrabold text-rose-700 mt-0.5">{summary.invalidEmails}</div>
            </button>

            <div className="bg-white p-4 rounded-xl border border-purple-200 shadow-xs bg-purple-50/20">
              <span className="text-[10px] uppercase font-bold tracking-wider text-purple-600">Target Category</span>
              <div className="text-sm font-extrabold text-purple-800 mt-1 truncate" title={activeCategory}>
                {activeCategory}
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-brand-200 shadow-xs bg-brand-50/20 col-span-2 sm:col-span-1">
              <span className="text-[10px] uppercase font-bold tracking-wider text-brand-600">Selected to Import</span>
              <div className="text-lg font-extrabold text-brand-700 mt-0.5">
                {selectedIds.size}
              </div>
            </div>
          </div>

          {/* Group Assignment Card */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <FolderPlus className="w-4 h-4 text-brand-600" />
                Assign Imported Contacts to Group
              </span>
              <p className="text-xs text-slate-500">
                Organize this extracted batch into a new or existing target segment.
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
                    placeholder="e.g. Q4 Executive Leads"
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

          {/* Interactive Editable Preview Table */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-card overflow-hidden">
            {/* Table Action Bar */}
            <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/50">
              <div className="flex items-center gap-2">
                <Table className="w-4 h-4 text-brand-600" />
                <span className="text-xs font-bold text-slate-900">
                  Pre-Import Review Table (Showing Extracted Fields Only)
                </span>
                <span className="text-[11px] text-slate-400 font-mono">
                  ({filteredContacts.length} of {contacts.length} rows • {selectedIds.size} selected)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Search */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search preview..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 w-44"
                  />
                </div>

                {/* Filter Pills */}
                <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 text-xs">
                  <button
                    type="button"
                    onClick={() => setFilterType('all')}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                      filterType === 'all' ? 'bg-brand-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    All ({contacts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterType('valid')}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                      filterType === 'valid' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Valid ({contacts.filter((c) => c.status === 'Valid' || c.status === 'Role-Based').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterType('unknown')}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                      filterType === 'unknown' ? 'bg-slate-700 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Unknown / Risky ({contacts.filter((c) => c.status === 'Unknown' || c.status === 'Catch-All' || c.status === 'Risky').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterType('duplicates')}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                      filterType === 'duplicates' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Duplicates ({contacts.filter((c) => c.isDuplicate || c.status === 'Duplicate').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterType('issues')}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                      filterType === 'issues' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Invalid ({contacts.filter((c) => c.status === 'Invalid').length})
                  </button>
                </div>

                {/* Select All Valid Shortcut */}
                <button
                  type="button"
                  onClick={handleSelectAllValid}
                  className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs"
                  title="Show and select all verified valid emails"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Select Valid ({contacts.filter((c) => (c.status === 'Valid' || c.status === 'Role-Based') && !c.isDuplicateInFile).length})</span>
                </button>

                {/* Remove Non-Valid Emails Action Button */}
                <button
                  type="button"
                  onClick={handleRemoveInvalid}
                  disabled={!contacts.some((c) => c.status !== 'Valid' && c.status !== 'Role-Based')}
                  className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
                  title="Remove all invalid or non-deliverable emails from the table"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                  <span>Remove Not-Valid Emails</span>
                </button>
              </div>
            </div>

            {filterType === 'valid' &&
              contacts.filter((c) => c.status === 'Valid' || c.status === 'Role-Based').length === 0 &&
              contacts.filter((c) => c.status === 'Unknown' || c.status === 'Catch-All').length > 0 && (
                <div className="mx-4 mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <strong>0 confirmed Valid rows:</strong> Your host/network blocked outbound SMTP port 25 probes or no external verification API key is set, so {contacts.filter((c) => c.status === 'Unknown' || c.status === 'Catch-All').length} MX-verified email(s) are under <strong>Unknown / Risky</strong>.
                  </div>
                  <button
                    type="button"
                    onClick={() => setFilterType('unknown')}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold hover:bg-amber-700 shrink-0 text-[11px]"
                  >
                    View & Select Unknown ({contacts.filter((c) => c.status === 'Unknown' || c.status === 'Catch-All' || c.status === 'Risky').length})
                  </button>
                </div>
              )}

            {/* Table */}
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50/80 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-3 w-8">
                      <input
                        type="checkbox"
                        disabled={selectableFilteredContacts.length === 0}
                        checked={isAllFilteredSelected}
                        onChange={handleToggleSelectAllVisible}
                        title={
                          selectableFilteredContacts.length === 0
                            ? 'No selectable emails in current filter'
                            : isAllFilteredSelected
                            ? `Deselect all ${selectableFilteredContacts.length} visible emails`
                            : `Select all ${selectableFilteredContacts.length} visible emails`
                        }
                        className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 disabled:opacity-40 cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">Contact Name</th>
                    <th className="py-2.5 px-3">Email Address</th>
                    <th className="py-2.5 px-3">Company Name</th>
                    <th className="py-2.5 px-3">Extraction Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredContacts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        No contacts found matching the selected filter.
                      </td>
                    </tr>
                  ) : (
                    filteredContacts.map((contact, index) => {
                      const isEditing = editingRowId === contact.id;
                      const isChecked = selectedIds.has(contact.id);
                      const isSelectable = contact.status !== 'Invalid' && !contact.isDuplicateInFile && contact.status !== 'Duplicate';

                      return (
                        <tr
                          key={contact.id || index}
                          className={`hover:bg-slate-50/80 transition-colors ${
                            isChecked ? 'bg-brand-50/30' : ''
                          } ${
                            contact.status === 'Invalid' ? 'bg-rose-50/40' : contact.isDuplicateInFile ? 'bg-amber-50/30' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <input
                              type="checkbox"
                              disabled={!isSelectable}
                              checked={isChecked}
                              onChange={() => handleToggleRow(contact)}
                              className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 disabled:opacity-30 cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">
                            {index + 1}
                          </td>

                          {/* Name Cell */}
                          <td className="py-2.5 px-3">
                            {isEditing ? (
                              <input
                                type="text"
                                value={editForm.name}
                                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                                className="px-2 py-1 text-xs border border-brand-300 rounded focus:outline-none w-full"
                              />
                            ) : (
                              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                                <span>{contact.name || <span className="text-slate-300 italic">Missing Name</span>}</span>
                                {contact.hasMissingName && (
                                  <span className="text-[10px] text-amber-600 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                                    Empty
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Email Cell */}
                          <td className="py-2.5 px-3 font-mono">
                            {isEditing ? (
                              <input
                                type="email"
                                value={editForm.email}
                                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                                className="px-2 py-1 text-xs border border-brand-300 rounded focus:outline-none w-full"
                              />
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <span className={contact.status === 'Invalid' ? 'text-rose-600 line-through' : 'text-slate-800'}>
                                  {contact.email}
                                </span>
                              </div>
                            )}
                          </td>

                          {/* Company Cell */}
                          <td className="py-2.5 px-3">
                            {isEditing ? (
                              <input
                                type="text"
                                value={editForm.company}
                                onChange={(e) => setEditForm({ ...editForm, company: e.target.value })}
                                className="px-2 py-1 text-xs border border-brand-300 rounded focus:outline-none w-full"
                              />
                            ) : (
                              <div className="text-slate-600 flex items-center gap-1.5">
                                <span>{contact.company || <span className="text-slate-300 italic">No Company</span>}</span>
                              </div>
                            )}
                          </td>

                          {/* Status Pill Cell */}
                          <td className="py-2.5 px-3">
                            {contact.status === 'Invalid' ? (
                              <span
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-800"
                                title={contact.verificationReason || 'Invalid email address'}
                              >
                                <XCircle className="w-3 h-3 text-rose-600" />
                                Invalid
                              </span>
                            ) : contact.status === 'Risky' ? (
                              <span
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800"
                                title={contact.verificationReason || 'Risky or disposable provider'}
                              >
                                <AlertTriangle className="w-3 h-3 text-amber-600" />
                                Risky
                              </span>
                            ) : contact.isDuplicateInFile ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800" title="Duplicate in this file">
                                Duplicate in File
                              </span>
                            ) : contact.status === 'Role-Based' ? (
                              <div className="flex items-center gap-1">
                                <span
                                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-blue-100 text-blue-800"
                                  title={contact.verificationReason || 'Role-based email address'}
                                >
                                  <ShieldCheck className="w-3 h-3 text-blue-600" />
                                  Role-Based
                                </span>
                                {contact.isDuplicateInDb && (
                                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-500 font-medium" title="Contact already in database">
                                    In DB
                                  </span>
                                )}
                              </div>
                            ) : contact.status === 'Valid' || contact.isValid ? (
                              <div className="flex items-center gap-1">
                                <span
                                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800"
                                  title={contact.verificationReason || 'Verified deliverable address'}
                                >
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                  Valid
                                </span>
                                {contact.isDuplicateInDb && (
                                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-500 font-medium" title="Contact already in database">
                                    In DB
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700">
                                {contact.status || 'Unverified'}
                              </span>
                            )}
                          </td>

                          {/* Actions Cell */}
                          <td className="py-2.5 px-3 text-right">
                            {isEditing ? (
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleSaveEdit(contact.id)}
                                  className="p-1 rounded bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
                                  title="Save"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={handleCancelEdit}
                                  className="p-1 rounded bg-slate-100 text-slate-500 hover:bg-slate-200"
                                  title="Cancel"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleStartEdit(contact)}
                                  className="p-1 rounded text-slate-400 hover:text-brand-600 hover:bg-brand-50"
                                  title="Edit row"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRow(contact.id)}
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

            {/* Bottom Footer Actions */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-500">
                Selected <span className="font-bold text-brand-600">{selectedIds.size}</span> contacts ready to import with auto-formatted names and companies.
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
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-accent-600 text-white text-xs font-bold hover:from-brand-700 hover:to-accent-700 shadow-md shadow-brand-500/20 disabled:opacity-60 flex items-center gap-2 transition-all"
                >
                  {importing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>{importing ? 'Importing Contacts...' : `Confirm & Import (${selectedIds.size})`}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Import Complete Success Banner */}
      {importComplete && finalReport && (
        <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-xl max-w-xl mx-auto text-center space-y-4 animate-in fade-in zoom-in-95 duration-200">
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-inner">
            <CheckCircle2 className="w-10 h-10" />
          </div>

          <div>
            <h2 className="text-xl font-extrabold text-slate-900">Import Successful!</h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              {finalReport.message}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 p-4 bg-slate-50 rounded-2xl border border-slate-200 text-xs text-left">
            <div>
              <span className="text-slate-400 block">Total Imported:</span>
              <span className="text-base font-extrabold text-emerald-600">
                {finalReport.importedCount || 0} Contacts
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Assigned Category:</span>
              <span className="text-base font-extrabold text-purple-700">
                {finalReport.category || activeCategory || 'General'}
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
              <span>Create Campaign for Group</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default SmartExcelImportPage;
