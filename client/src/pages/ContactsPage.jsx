import React, { useState, useEffect } from 'react';
import {
  Users,
  Plus,
  Upload,
  Download,
  Search,
  Filter,
  Trash2,
  Edit2,
  CheckCircle,
  AlertCircle,
  Tag,
  Folder,
  FolderPlus,
  FileSpreadsheet,
  Check,
  X,
  ShieldCheck,
  RefreshCw
} from 'lucide-react';
import Modal from '../components/common/Modal';
import { contactService } from '../services/contactService';
import { verificationService } from '../services/verificationService';
import { useNotification } from '../context/NotificationContext';
import { isValidEmail } from '../utils/validators';
import { sanitizeSpreadsheetCell } from '../utils/sanitizeHtml';
import * as XLSX from 'xlsx';

const ContactsPage = () => {
  const [contacts, setContacts] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('All');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [categoryStats, setCategoryStats] = useState({
    totalAcrossAll: 0,
    categoryCounts: { 'Real Estate': 0, 'Video Editing': 0 },
    categories: ['Real Estate', 'Video Editing'],
    verificationCounts: {}
  });
  const [selectedTag, setSelectedTag] = useState('All');

  // Modal States
  const [isAddEditModalOpen, setIsAddEditModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState(null);
  const [isCreatingInlineGroup, setIsCreatingInlineGroup] = useState(false);

  // Group Assignment States
  const [assignMode, setAssignMode] = useState('existing'); // 'existing' | 'new' | 'remove'
  const [targetGroupForAssign, setTargetGroupForAssign] = useState('');
  const [newGroupForAssign, setNewGroupForAssign] = useState('');
  const [singleAssignContact, setSingleAssignContact] = useState(null);
  const [addSelectedToNewGroup, setAddSelectedToNewGroup] = useState(true);

  // Form State
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    company: '',
    jobTitle: '',
    phone: '',
    group: '',
    category: 'Real Estate',
    tags: '',
    customFields: ''
  });

  const [newGroupName, setNewGroupName] = useState('');
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [reverifyingId, setReverifyingId] = useState(null);

  const { success, error, warning, info } = useNotification();

  const handleReverifyContact = async (contactId) => {
    setReverifyingId(contactId);
    try {
      info('Querying DNS & MX mail servers for deliverability signals...');
      const res = await verificationService.reverifyContact(contactId);
      success(res.message || 'Contact verification complete!');
      setContacts((prev) =>
        prev.map((c) => (c._id === contactId ? { ...c, ...res.contact } : c))
      );
    } catch (err) {
      error('Failed to reverify contact.');
    } finally {
      setReverifyingId(null);
    }
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [contactsRes, groupsRes, catStatsRes] = await Promise.all([
        contactService.getContacts({
          search,
          group: selectedGroup !== 'All' ? selectedGroup : undefined,
          category: selectedCategory !== 'All' ? selectedCategory : undefined
        }),
        contactService.getGroups(),
        contactService.getCategoryStats().catch(() => null)
      ]);
      setContacts(contactsRes.contacts || []);
      setGroups(groupsRes.groups || []);
      if (catStatsRes) setCategoryStats(catStatsRes);
    } catch (err) {
      error(err.response?.data?.message || 'Failed to load contacts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedGroup, selectedCategory]);

  // Debounced Search
  useEffect(() => {
    const timer = setTimeout(() => {
      loadData();
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const handleOpenAdd = () => {
    setEditingContact(null);
    setIsCreatingInlineGroup(false);
    setFormData({
      firstName: '',
      lastName: '',
      email: '',
      company: '',
      jobTitle: '',
      phone: '',
      group: selectedGroup !== 'All' ? selectedGroup : '',
      category: selectedCategory !== 'All' ? selectedCategory : 'Real Estate',
      tags: '',
      customFields: ''
    });
    setIsAddEditModalOpen(true);
  };

  const handleOpenEdit = (contact) => {
    setEditingContact(contact);
    setIsCreatingInlineGroup(false);
    setFormData({
      firstName: contact.firstName || '',
      lastName: contact.lastName || '',
      email: contact.email || '',
      company: contact.company || contact.companyName || '',
      jobTitle: contact.jobTitle || '',
      phone: contact.phone || '',
      group: contact.group || '',
      category: contact.category || contact.group || 'General',
      tags: Array.isArray(contact.tags) ? contact.tags.join(', ') : '',
      customFields: contact.customFields ? JSON.stringify(contact.customFields, null, 2) : ''
    });
    setIsAddEditModalOpen(true);
  };

  const handleSaveContact = async (e) => {
    e.preventDefault();
    if (!formData.email.trim() || !isValidEmail(formData.email)) {
      error('Please provide a valid email format.');
      return;
    }

    let parsedCustomFields = {};
    if (formData.customFields.trim()) {
      try {
        parsedCustomFields = JSON.parse(formData.customFields);
      } catch (err) {
        error('Custom fields must be valid JSON format (e.g. {"tier": "VIP"}).');
        return;
      }
    }

    const payload = {
      ...formData,
      tags: formData.tags ? formData.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
      customFields: parsedCustomFields
    };

    try {
      if (editingContact) {
        await contactService.updateContact(editingContact._id || editingContact.id, payload);
        success('Contact updated successfully!');
      } else {
        await contactService.createContact(payload);
        success('Contact added to audience!');
      }
      setIsAddEditModalOpen(false);
      loadData();
    } catch (err) {
      error(err.response?.data?.message || 'Failed to save contact.');
    }
  };

  const handleDeleteContact = async (id) => {
    if (!window.confirm('Are you sure you want to delete this contact?')) return;
    try {
      await contactService.deleteContact(id);
      success('Contact deleted.');
      loadData();
    } catch (err) {
      error('Failed to delete contact.');
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    if (!window.confirm(`Delete ${selectedIds.size} selected contacts?`)) return;
    try {
      await contactService.deleteMultipleContacts(Array.from(selectedIds));
      success(`${selectedIds.size} contacts deleted.`);
      setSelectedIds(new Set());
      loadData();
    } catch (err) {
      error('Failed to bulk delete contacts.');
    }
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    if (!newGroupName.trim()) {
      warning('Please enter a group name.');
      return;
    }
    try {
      const contactIds = addSelectedToNewGroup && selectedIds.size > 0 ? Array.from(selectedIds) : [];
      const res = await contactService.createGroup({
        name: newGroupName.trim(),
        contactIds
      });
      success(res.message || `Group "${newGroupName.trim()}" created successfully!`);
      setNewGroupName('');
      setAddSelectedToNewGroup(true);
      setIsGroupModalOpen(false);
      loadData();
    } catch (err) {
      error(err.response?.data?.message || 'Failed to create contact group.');
    }
  };

  const handleAssignToGroup = async (e) => {
    e?.preventDefault();
    let finalGroupName = '';

    if (assignMode === 'new') {
      if (!newGroupForAssign.trim()) {
        warning('Please enter a name for the new group.');
        return;
      }
      finalGroupName = newGroupForAssign.trim();
    } else if (assignMode === 'existing') {
      if (!targetGroupForAssign) {
        warning('Please select an existing group.');
        return;
      }
      finalGroupName = targetGroupForAssign;
    } else if (assignMode === 'remove') {
      finalGroupName = '';
    }

    const idsToAssign = singleAssignContact
      ? [singleAssignContact._id || singleAssignContact.id]
      : Array.from(selectedIds);

    if (idsToAssign.length === 0) {
      warning('No contacts selected to assign.');
      return;
    }

    try {
      const res = await contactService.assignContactsToGroup({
        contactIds: idsToAssign,
        groupName: finalGroupName
      });
      success(res.message || `Contacts updated successfully!`);
      setIsAssignModalOpen(false);
      setSingleAssignContact(null);
      setNewGroupForAssign('');
      setTargetGroupForAssign('');
      setSelectedIds(new Set());
      loadData();
    } catch (err) {
      error(err.response?.data?.message || 'Failed to assign contacts to group.');
    }
  };

  // Export Contacts to CSV
  const handleExportCSV = () => {
    if (contacts.length === 0) {
      warning('No contacts to export.');
      return;
    }
    const exportData = contacts.map((c) => ({
      'First Name': sanitizeSpreadsheetCell(c.firstName || ''),
      'Last Name': sanitizeSpreadsheetCell(c.lastName || ''),
      'Email': sanitizeSpreadsheetCell(c.email || ''),
      'Company': sanitizeSpreadsheetCell(c.company || c.companyName || ''),
      'Job Title': sanitizeSpreadsheetCell(c.jobTitle || ''),
      'Phone': sanitizeSpreadsheetCell(c.phone || ''),
      'Category': sanitizeSpreadsheetCell(c.category || ''),
      'Group': sanitizeSpreadsheetCell(c.group || ''),
      'Tags': sanitizeSpreadsheetCell(Array.isArray(c.tags) ? c.tags.join(';') : ''),
      'Subscribed': c.isUnsubscribed ? 'No' : 'Yes'
    }));

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Contacts');
    XLSX.writeFile(workbook, `MailFlow_Contacts_${new Date().toISOString().split('T')[0]}.xlsx`);
    success('Contacts exported successfully!');
  };

  // CSV/Excel Import Handler
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);
    if (selectedGroup !== 'All') {
      formData.append('group', selectedGroup);
    }

    try {
      const res = await contactService.importContacts(formData);
      success(`Imported ${res.imported || 0} contacts! (${res.duplicatesSkipped || 0} duplicates skipped)`);
      setIsImportModalOpen(false);
      loadData();
    } catch (err) {
      error(err.response?.data?.message || 'Failed to import contacts file.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Contact Management
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Manage subscriber lists, validate addresses, import CSV/Excel spreadsheets, and organize groups.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.size > 0 && (
            <>
              <button
                onClick={handleBulkDelete}
                className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-100 flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete ({selectedIds.size})</span>
              </button>

              <button
                onClick={() => {
                  setSingleAssignContact(null);
                  setAssignMode(groups.length > 0 ? 'existing' : 'new');
                  setTargetGroupForAssign(groups[0]?.name || '');
                  setNewGroupForAssign('');
                  setIsAssignModalOpen(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-purple-50 border border-purple-200 text-purple-700 text-xs font-semibold hover:bg-purple-100 flex items-center gap-1.5 transition-colors shadow-xs"
              >
                <FolderPlus className="w-3.5 h-3.5 text-purple-600" />
                <span>Assign to Group ({selectedIds.size})</span>
              </button>
            </>
          )}

          <button
            onClick={() => {
              setAddSelectedToNewGroup(selectedIds.size > 0);
              setIsGroupModalOpen(true);
            }}
            className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <Folder className="w-3.5 h-3.5 text-slate-400" />
            <span>Manage Groups</span>
          </button>

          <button
            onClick={handleExportCSV}
            className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-slate-400" />
            <span>Export</span>
          </button>

          <button
            onClick={() => setIsImportModalOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-brand-50 border border-brand-200 text-brand-700 text-xs font-semibold hover:bg-brand-100 flex items-center gap-1.5 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV/Excel</span>
          </button>

          <button
            onClick={handleOpenAdd}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-accent-600 hover:from-brand-700 hover:to-accent-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-md shadow-brand-500/25 transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>Add Contact</span>
          </button>
        </div>
      </div>

      {/* Category Summary KPI Cards (Requirement 2) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400">Total Across All Categories</span>
          <div className="text-xl font-extrabold text-slate-900 mt-0.5">{categoryStats.totalAcrossAll || contacts.length}</div>
          <span className="text-[11px] text-slate-500 mt-0.5 block">Overall audience database</span>
        </div>

        <div
          onClick={() => setSelectedCategory('Real Estate')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer ${
            selectedCategory === 'Real Estate'
              ? 'bg-purple-50/70 border-purple-300 ring-2 ring-purple-500/20 shadow-sm'
              : 'bg-white border-slate-200/80 hover:border-purple-200 hover:bg-purple-50/20 shadow-xs'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase font-bold tracking-wider text-purple-600">Real Estate Emails</span>
            <span className="text-sm">🏢</span>
          </div>
          <div className="text-xl font-extrabold text-purple-900 mt-0.5">
            {categoryStats.categoryCounts?.['Real Estate'] || 0}
          </div>
          <span className="text-[11px] text-purple-600 font-medium mt-0.5 block">
            {selectedCategory === 'Real Estate' ? '✓ Currently filtered' : 'Click to filter'}
          </span>
        </div>

        <div
          onClick={() => setSelectedCategory('Video Editing')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer ${
            selectedCategory === 'Video Editing'
              ? 'bg-indigo-50/70 border-indigo-300 ring-2 ring-indigo-500/20 shadow-sm'
              : 'bg-white border-slate-200/80 hover:border-indigo-200 hover:bg-indigo-50/20 shadow-xs'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase font-bold tracking-wider text-indigo-600">Video Editing Emails</span>
            <span className="text-sm">🎬</span>
          </div>
          <div className="text-xl font-extrabold text-indigo-900 mt-0.5">
            {categoryStats.categoryCounts?.['Video Editing'] || 0}
          </div>
          <span className="text-[11px] text-indigo-600 font-medium mt-0.5 block">
            {selectedCategory === 'Video Editing' ? '✓ Currently filtered' : 'Click to filter'}
          </span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-emerald-200/80 shadow-xs bg-emerald-50/10">
          <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-600">Verified Valid Mailboxes</span>
          <div className="text-xl font-extrabold text-emerald-700 mt-0.5">
            {categoryStats.verificationCounts?.Valid || contacts.filter((c) => c.verificationStatus === 'Valid').length}
          </div>
          <span className="text-[11px] text-emerald-600 mt-0.5 block">100% deliverable</span>
        </div>
      </div>

      {/* Category Tabs Filter Bar (Requirement 1 & 2) */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedCategory('All')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
            selectedCategory === 'All'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          All Categories ({categoryStats.totalAcrossAll || contacts.length})
        </button>

        <button
          type="button"
          onClick={() => setSelectedCategory('Real Estate')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap ${
            selectedCategory === 'Real Estate'
              ? 'bg-purple-600 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-purple-700 hover:bg-purple-50'
          }`}
        >
          <span>🏢 Real Estate</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-purple-100 text-purple-800">
            {categoryStats.categoryCounts?.['Real Estate'] || 0}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSelectedCategory('Video Editing')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap ${
            selectedCategory === 'Video Editing'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-indigo-700 hover:bg-indigo-50'
          }`}
        >
          <span>🎬 Video Editing</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-indigo-100 text-indigo-800">
            {categoryStats.categoryCounts?.['Video Editing'] || 0}
          </span>
        </button>

        {/* Dynamic extra categories */}
        {Object.entries(categoryStats.categoryCounts || {})
          .filter(([cat]) => cat !== 'Real Estate' && cat !== 'Video Editing' && cat !== 'General' && cat)
          .map(([cat, count]) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap ${
                selectedCategory === cat
                  ? 'bg-brand-600 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>📁 {cat}</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-600 font-mono">
                {count}
              </span>
            </button>
          ))}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-card flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, company..."
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 text-slate-900"
          />
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <span className="text-xs font-semibold text-slate-500 shrink-0">Group:</span>
          <select
            value={selectedGroup}
            onChange={(e) => setSelectedGroup(e.target.value)}
            className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 text-slate-700"
          >
            <option value="All">All Groups</option>
            {groups.map((g) => (
              <option key={g._id || g.name} value={g.name}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Contacts Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 border-b border-slate-100 text-slate-400 uppercase font-semibold text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-4 w-10">
                  <input
                    type="checkbox"
                    checked={contacts.length > 0 && selectedIds.size === contacts.length}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds(new Set(contacts.map((c) => c._id || c.id)));
                      } else {
                        setSelectedIds(new Set());
                      }
                    }}
                    className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                </th>
                <th className="py-3 px-4">Contact</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Company & Role</th>
                <th className="py-3 px-4">Group / Tags</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Added</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {contacts.length > 0 ? (
                contacts.map((c) => {
                  const id = c._id || c.id;
                  const isChecked = selectedIds.has(id);

                  return (
                    <tr
                      key={id}
                      className={`hover:bg-slate-50/80 transition-colors ${isChecked ? 'bg-brand-50/30' : ''}`}
                    >
                      <td className="py-3 px-4">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            const newSet = new Set(selectedIds);
                            if (e.target.checked) newSet.add(id);
                            else newSet.delete(id);
                            setSelectedIds(newSet);
                          }}
                          className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                        />
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">
                          {c.firstName || c.lastName ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : 'Unnamed Contact'}
                        </div>
                        <div className="text-[11px] text-slate-500">{c.email}</div>
                      </td>
                      <td className="py-3 px-4">
                        {c.category === 'Real Estate' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-200 shadow-xs">
                            🏢 Real Estate
                          </span>
                        ) : c.category === 'Video Editing' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200 shadow-xs">
                            🎬 Video Editing
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-slate-100 text-slate-700">
                            {c.category || c.group || 'General'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-800 font-semibold">{c.company || c.companyName || '—'}</div>
                        <div className="text-[11px] text-slate-400">{c.jobTitle || '—'}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {c.group ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSingleAssignContact(c);
                                setAssignMode('existing');
                                setTargetGroupForAssign(c.group);
                                setNewGroupForAssign('');
                                setIsAssignModalOpen(true);
                              }}
                              className="group inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-semibold hover:bg-purple-100 transition-colors"
                              title="Click to change or reassign group"
                            >
                              <span>📁 {c.group}</span>
                              <Edit2 className="w-2.5 h-2.5 opacity-60 group-hover:opacity-100" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setSingleAssignContact(c);
                                setAssignMode(groups.length > 0 ? 'existing' : 'new');
                                setTargetGroupForAssign(groups[0]?.name || '');
                                setNewGroupForAssign('');
                                setIsAssignModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 border border-dashed border-slate-300 text-slate-500 text-[10px] font-medium hover:bg-purple-50 hover:text-purple-700 hover:border-purple-300 transition-colors"
                              title="Assign this contact to a group"
                            >
                              <Plus className="w-2.5 h-2.5" />
                              <span>Group</span>
                            </button>
                          )}
                          {Array.isArray(c.tags) &&
                            c.tags.map((tag, idx) => (
                              <span key={idx} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">
                                #{tag}
                              </span>
                            ))}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-col gap-1 items-start">
                          {c.isUnsubscribed ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              Unsubscribed
                            </span>
                          ) : c.isBounced || c.isBlocked ? (
                            <span
                              className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300"
                              title={c.bounceReason || c.blockedReason || 'Previously bounced/blocked'}
                            >
                              {c.isBounced ? 'Bounced' : 'Blocked'}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Subscribed
                            </span>
                          )}

                          {/* Email Verification Status Pill */}
                          {c.verificationStatus === 'Valid' && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300" title={c.verificationReason}>
                              ✓ Valid MX
                            </span>
                          )}
                          {c.verificationStatus === 'Invalid' && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-800 border border-rose-300" title={c.verificationReason}>
                              ✕ Invalid
                            </span>
                          )}
                          {c.verificationStatus === 'Risky' && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-300" title={c.verificationReason}>
                              ⚠ Risky
                            </span>
                          )}
                          {c.verificationStatus === 'Role-Based' && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-blue-100 text-blue-800 border border-blue-300" title={c.verificationReason}>
                              Role-Based
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-400 text-[11px]">
                        {c.createdAt ? new Date(c.createdAt).toLocaleDateString() : 'Recent'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {(c.isBounced || c.isBlocked) && !c.isUnsubscribed && (
                            <button
                              onClick={async () => {
                                try {
                                  const res = await contactService.reactivateContacts([id]);
                                  success(res.message || 'Contact reactivated for sending!');
                                  loadData();
                                } catch (err) {
                                  error(err.response?.data?.message || 'Failed to reactivate contact.');
                                }
                              }}
                              className="p-1.5 rounded-lg text-amber-600 hover:text-emerald-700 hover:bg-emerald-50 transition-colors"
                              title="Clear bounce/block and reactivate contact for campaigns"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() => handleReverifyContact(id)}
                            disabled={reverifyingId === id}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-brand-600 hover:bg-brand-50 transition-colors"
                            title="Re-verify email via DNS & MX check"
                          >
                            <ShieldCheck className={`w-3.5 h-3.5 ${reverifyingId === id ? 'animate-pulse text-brand-600' : ''}`} />
                          </button>
                          <button
                            onClick={() => handleOpenEdit(c)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                            title="Edit contact"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteContact(id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                            title="Delete contact"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <span>No contacts found. Click "Add Contact" or "Import CSV" to populate your audience.</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Contact Modal */}
      <Modal
        isOpen={isAddEditModalOpen}
        onClose={() => setIsAddEditModalOpen(false)}
        title={editingContact ? 'Edit Contact' : 'Add New Contact'}
        subtitle="Configure recipient profile attributes and custom fields for dynamic personalizations"
      >
        <form onSubmit={handleSaveContact} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">First Name</label>
              <input
                type="text"
                value={formData.firstName}
                onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                placeholder="Arun"
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Last Name</label>
              <input
                type="text"
                value={formData.lastName}
                onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                placeholder="Patel"
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Email Address <span className="text-rose-500">*</span>
            </label>
            <input
              type="email"
              required
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              placeholder="arun@abctech.io"
              className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company Name</label>
              <input
                type="text"
                value={formData.company}
                onChange={(e) => setFormData({ ...formData, company: e.target.value })}
                placeholder="ABC Technologies"
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Job Title</label>
              <input
                type="text"
                value={formData.jobTitle}
                onChange={(e) => setFormData({ ...formData, jobTitle: e.target.value })}
                placeholder="Senior Engineer"
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email Category <span className="text-purple-600 font-bold">*</span>
              </label>
              <select
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              >
                <option value="Real Estate">🏢 Real Estate</option>
                <option value="Video Editing">🎬 Video Editing</option>
                <option value="General">📁 General</option>
              </select>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">Group</label>
                <button
                  type="button"
                  onClick={() => setIsCreatingInlineGroup(!isCreatingInlineGroup)}
                  className="text-[11px] text-purple-600 font-semibold hover:underline"
                >
                  {isCreatingInlineGroup ? 'Choose existing' : '+ New group'}
                </button>
              </div>
              {isCreatingInlineGroup ? (
                <input
                  type="text"
                  value={formData.group}
                  onChange={(e) => setFormData({ ...formData, group: e.target.value })}
                  placeholder="Enter new group name..."
                  className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-purple-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                />
              ) : (
                <select
                  value={formData.group}
                  onChange={(e) => setFormData({ ...formData, group: e.target.value })}
                  className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                >
                  <option value="">No Group</option>
                  {groups.map((g) => (
                    <option key={g._id || g.name} value={g.name}>
                      {g.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tags (comma separated)</label>
            <input
              type="text"
              value={formData.tags}
              onChange={(e) => setFormData({ ...formData, tags: e.target.value })}
              placeholder="vip, dev, leads2026"
              className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Custom Fields (JSON format)
            </label>
            <textarea
              rows={3}
              value={formData.customFields}
              onChange={(e) => setFormData({ ...formData, customFields: e.target.value })}
              placeholder='{ "tier": "Enterprise", "region": "APAC" }'
              className="w-full font-mono text-xs p-3 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Access in templates using <code>{"{{tier}}"}</code> or <code>{"{{customFields.tier}}"}</code>
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsAddEditModalOpen(false)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-xl shadow-md shadow-brand-500/20"
            >
              {editingContact ? 'Update Contact' : 'Save Contact'}
            </button>
          </div>
        </form>
      </Modal>

      {/* CSV / Excel Import Modal */}
      <Modal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        title="Import Contacts from CSV / Excel"
        subtitle="Batch upload contacts. MailFlow automatically detects duplicates, validates email syntax, and maps columns."
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="p-4 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/50 hover:bg-slate-50 text-center flex flex-col items-center justify-center cursor-pointer transition-colors relative">
            <Upload className="w-8 h-8 text-brand-500 mb-2" />
            <p className="text-xs font-semibold text-slate-800">
              Click to select or drag and drop your spreadsheet
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Supports .csv, .xlsx, .xls
            </p>
            <input
              type="file"
              accept=".csv, .xlsx, .xls"
              onChange={handleFileUpload}
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
          </div>

          <div className="bg-brand-50/50 border border-brand-100 rounded-xl p-3 text-xs text-brand-900 space-y-1">
            <p className="font-semibold">Supported column headers:</p>
            <p className="text-[11px] text-brand-700 font-mono">
              email, firstName, lastName, companyName, jobTitle, phone, group, tags
            </p>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => {
                // Download sample CSV
                const sample = 'firstName,lastName,email,companyName,jobTitle,phone\nArun,Patel,arun@abctech.io,ABC Technologies,Platform Lead,+1555234567\nPriya,Sharma,priya@xyzsolutions.com,XYZ Solutions,Director of Eng,+1555987654\n';
                const blob = new Blob([sample], { type: 'text/csv' });
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'mailflow_sample_import.csv';
                a.click();
              }}
              className="text-xs font-semibold text-brand-600 hover:text-brand-700 flex items-center gap-1"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Download sample CSV template</span>
            </button>
            <button
              type="button"
              onClick={() => setIsImportModalOpen(false)}
              className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* Group Management Modal */}
      <Modal
        isOpen={isGroupModalOpen}
        onClose={() => setIsGroupModalOpen(false)}
        title="Manage Contact Groups"
        subtitle="Organize audiences for targeted campaign blasts"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <form onSubmit={handleCreateGroup} className="space-y-3">
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="e.g. VIP Clients, Campus 2026..."
                className="flex-1 px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-xl shadow-sm whitespace-nowrap"
              >
                Create Group
              </button>
            </div>

            {selectedIds.size > 0 && (
              <label className="flex items-center gap-2 text-xs font-medium text-purple-900 bg-purple-50 p-2.5 rounded-xl border border-purple-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={addSelectedToNewGroup}
                  onChange={(e) => setAddSelectedToNewGroup(e.target.checked)}
                  className="rounded border-purple-300 text-purple-600 focus:ring-purple-500"
                />
                <span>
                  Automatically add <strong>{selectedIds.size}</strong> selected contact(s) into this group
                </span>
              </label>
            )}
          </form>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-60 overflow-y-auto">
            {groups.length > 0 ? (
              groups.map((g) => (
                <div key={g._id || g.name} className="flex items-center justify-between p-3 text-xs hover:bg-slate-50/70 transition-colors">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold text-slate-800 truncate">{g.name}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 shrink-0">
                      {g.contactCount || 0} {g.contactCount === 1 ? 'contact' : 'contacts'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedGroup(g.name);
                        setIsGroupModalOpen(false);
                      }}
                      className="px-2 py-1 text-[11px] font-semibold text-brand-600 hover:text-brand-800 hover:bg-brand-50 rounded-lg transition-colors"
                    >
                      Filter
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (window.confirm(`Delete group "${g.name}"? Contacts in this group will be unassigned, not deleted.`)) {
                          await contactService.deleteGroup(g._id || g.id);
                          success(`Group "${g.name}" deleted.`);
                          loadData();
                        }
                      }}
                      className="text-slate-400 hover:text-rose-600 p-1 rounded-lg transition-colors"
                      title="Delete group"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="p-4 text-center text-xs text-slate-400">
                No custom groups yet. Type a name above to create your first group!
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* Assign Contacts to Group Modal */}
      <Modal
        isOpen={isAssignModalOpen}
        onClose={() => {
          setIsAssignModalOpen(false);
          setSingleAssignContact(null);
        }}
        title="Assign Contacts to Group"
        subtitle={
          singleAssignContact
            ? `Select or create a group for ${singleAssignContact.email}`
            : `Assign ${selectedIds.size} selected contact(s) to a group`
        }
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          {/* Mode Selector Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => setAssignMode('existing')}
              className={`py-1.5 rounded-lg transition-all ${
                assignMode === 'existing'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Existing Group
            </button>
            <button
              type="button"
              onClick={() => setAssignMode('new')}
              className={`py-1.5 rounded-lg transition-all ${
                assignMode === 'new'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              + New Group
            </button>
            <button
              type="button"
              onClick={() => setAssignMode('remove')}
              className={`py-1.5 rounded-lg transition-all ${
                assignMode === 'remove'
                  ? 'bg-white text-rose-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Remove Group
            </button>
          </div>

          {/* Mode: Existing Group */}
          {assignMode === 'existing' && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">Choose Group</label>
              {groups.length > 0 ? (
                <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {groups.map((g) => (
                    <label
                      key={g._id || g.name}
                      className={`flex items-center justify-between p-2.5 text-xs cursor-pointer hover:bg-slate-50 transition-colors ${
                        targetGroupForAssign === g.name ? 'bg-purple-50/70 font-semibold' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="targetGroup"
                          value={g.name}
                          checked={targetGroupForAssign === g.name}
                          onChange={() => setTargetGroupForAssign(g.name)}
                          className="text-purple-600 focus:ring-purple-500"
                        />
                        <span className="text-slate-800">{g.name}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-600 font-mono">
                        {g.contactCount || 0} contacts
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <div className="p-4 text-center text-xs text-slate-400 border border-slate-200 rounded-xl bg-slate-50/50">
                  <p>No existing groups found.</p>
                  <button
                    type="button"
                    onClick={() => setAssignMode('new')}
                    className="mt-2 text-xs font-semibold text-brand-600 hover:underline"
                  >
                    + Create a new group now
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Mode: New Group */}
          {assignMode === 'new' && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                New Group Name <span className="text-purple-600 font-bold">*</span>
              </label>
              <input
                type="text"
                autoFocus
                value={newGroupForAssign}
                onChange={(e) => setNewGroupForAssign(e.target.value)}
                placeholder="e.g. VIP Clients, High Value Leads..."
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
              />
              <p className="text-[11px] text-slate-400">
                A new group will be created and all selected contacts will be added to it.
              </p>
            </div>
          )}

          {/* Mode: Remove Group */}
          {assignMode === 'remove' && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              <p className="font-semibold">Clear Group Assignment</p>
              <p className="mt-0.5 text-rose-700">
                {singleAssignContact
                  ? `Remove ${singleAssignContact.email} from their current group?`
                  : `Remove all ${selectedIds.size} selected contact(s) from their assigned group?`}
              </p>
            </div>
          )}

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setIsAssignModalOpen(false);
                setSingleAssignContact(null);
              }}
              className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleAssignToGroup}
              disabled={assignMode === 'existing' && groups.length === 0}
              className={`px-4 py-2 text-xs font-semibold rounded-xl text-white transition-all shadow-md ${
                assignMode === 'remove'
                  ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-500/20'
                  : 'bg-purple-600 hover:bg-purple-700 shadow-purple-500/20'
              }`}
            >
              {assignMode === 'remove'
                ? 'Remove from Group'
                : assignMode === 'new'
                ? 'Create Group & Assign'
                : 'Apply Group'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default ContactsPage;
