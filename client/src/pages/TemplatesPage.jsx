import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText,
  Plus,
  Copy,
  Trash2,
  Edit2,
  Sparkles,
  Search,
  Check,
  Send,
  Eye
} from 'lucide-react';
import Modal from '../components/common/Modal';
import { templateService } from '../services/templateService';
import { useNotification } from '../context/NotificationContext';
import { PREBUILT_TEMPLATES } from '../utils/templatesData';

const TemplatesPage = () => {
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [search, setSearch] = useState('');

  // Add / Edit Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    category: 'Welcome Emails',
    description: '',
    subject: '',
    html: ''
  });

  const { success, error } = useNotification();
  const navigate = useNavigate();

  const loadTemplates = async () => {
    setLoading(true);
    try {
      const res = await templateService.getTemplates();
      // Combine API templates with prebuilts (deduplicated by _id, id, or normalized name)
      const apiTemplates = res.templates || [];
      const seenKeys = new Set();
      const combined = [];
      for (const tmpl of [...apiTemplates, ...PREBUILT_TEMPLATES]) {
        const key = String(tmpl._id || tmpl.id || tmpl.name || '').toLowerCase();
        if (key && !seenKeys.has(key)) {
          seenKeys.add(key);
          combined.push(tmpl);
        }
      }
      setTemplates(combined);
    } catch (err) {
      error(err.response?.data?.message || 'Could not reach template library; showing built-in defaults.');
      setTemplates(PREBUILT_TEMPLATES);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTemplates();
  }, []);

  const categories = [
    'All',
    'General',
    'Video Editing Pitch',
    'Welcome Emails',
    'Internship Invitations',
    'Job Recruitment',
    'Business Promotions',
    'Event Invitations',
    'Follow-up Emails',
    'Newsletter Emails'
  ];

  const filteredTemplates = templates.filter((t) => {
    const matchesCategory = selectedCategory === 'All' || (t.category || 'General') === selectedCategory;
    const matchesSearch =
      !search ||
      (t.name || '').toLowerCase().includes(search.toLowerCase()) ||
      (t.subject || '').toLowerCase().includes(search.toLowerCase()) ||
      (t.description || '').toLowerCase().includes(search.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const handleOpenAdd = () => {
    setEditingTemplate(null);
    setFormData({
      name: '',
      category: 'Welcome Emails',
      description: '',
      subject: '',
      html: ''
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (tmpl) => {
    setEditingTemplate(tmpl);
    setFormData({
      name: tmpl.name,
      category: tmpl.category || 'Welcome Emails',
      description: tmpl.description || '',
      subject: tmpl.subject,
      html: tmpl.html
    });
    setIsModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!formData.name || !formData.subject || !formData.html) {
      error('Please complete name, subject and template HTML.');
      return;
    }

    try {
      if (editingTemplate && editingTemplate._id) {
        await templateService.updateTemplate(editingTemplate._id, formData);
        success('Template updated successfully!');
      } else {
        await templateService.createTemplate(formData);
        success('New template saved to your library!');
      }
      setIsModalOpen(false);
      loadTemplates();
    } catch (err) {
      error(err.response?.data?.message || 'Failed to save template.');
    }
  };

  const handleDuplicate = async (tmpl) => {
    try {
      const duplicated = {
        name: `${tmpl.name} (Copy)`,
        category: tmpl.category,
        description: tmpl.description,
        subject: tmpl.subject,
        html: tmpl.html
      };
      await templateService.createTemplate(duplicated);
      success(`Template duplicated as "${duplicated.name}"!`);
      loadTemplates();
    } catch (err) {
      error('Failed to duplicate template.');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this template from your library?')) return;
    try {
      await templateService.deleteTemplate(id);
      success('Template deleted.');
      loadTemplates();
    } catch (err) {
      error(err.response?.data?.message || 'Failed to delete template.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Email Templates Library
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Pre-designed, high-converting templates covering recruiting, internships, follow-ups, newsletters, and promotions.
          </p>
        </div>

        <button
          onClick={handleOpenAdd}
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-accent-600 hover:from-brand-700 hover:to-accent-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-md shadow-brand-500/25 transition-all self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Create Template</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-card">
        <div className="flex items-center gap-1.5 overflow-x-auto w-full md:w-auto pb-1 md:pb-0">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                selectedCategory === cat
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search templates..."
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 text-slate-900"
          />
        </div>
      </div>

      {/* Template Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredTemplates.map((tmpl) => (
          <div
            key={tmpl.id || tmpl._id}
            className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-card hover:shadow-card-hover transition-all duration-200 flex flex-col justify-between group"
          >
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-semibold text-brand-700 bg-brand-50 border border-brand-200/60 px-2 py-0.5 rounded-md">
                    {tmpl.category || 'General'}
                  </span>
                  {tmpl.format === 'text' && (
                    <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-md">
                      Text Format
                    </span>
                  )}
                </div>
                <Sparkles className="w-4 h-4 text-accent-500" />
              </div>

              <h3 className="text-base font-bold text-slate-900 group-hover:text-brand-600 transition-colors">
                {tmpl.name}
              </h3>
              <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                {tmpl.description || 'Personalized email layout with dynamic tags.'}
              </p>

              <div className="mt-3 p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-[11px] text-slate-600">
                <span className="font-semibold text-slate-700 block mb-0.5">Subject:</span>
                <span className="font-mono text-slate-800 line-clamp-1">{tmpl.subject}</span>
              </div>
            </div>

            <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-1">
                <button
                  onClick={() => handleDuplicate(tmpl)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                  title="Duplicate Template"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                {tmpl._id && (
                  <>
                    <button
                      onClick={() => handleOpenEdit(tmpl)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                      title="Edit Template"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDelete(tmpl._id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>

              <button
                onClick={() => {
                  sessionStorage.setItem('mailflow_selected_template', JSON.stringify(tmpl));
                  navigate('/campaigns/new');
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-brand-600 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Use in Campaign</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Add / Edit Template Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingTemplate ? 'Edit Template' : 'Create Custom Template'}
        subtitle="Craft an HTML template with variable tags for repeated use"
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Template Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Product Demo Followup"
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Category
              </label>
              <select
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              >
                {categories.filter((c) => c !== 'All').map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Description
            </label>
            <input
              type="text"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Brief summary of when to use this template"
              className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Email Subject <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={formData.subject}
              onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
              placeholder="Hello {{firstName|there}}, quick question regarding {{companyName}}"
              className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Template HTML Content <span className="text-rose-500">*</span>
            </label>
            <textarea
              required
              rows={10}
              value={formData.html}
              onChange={(e) => setFormData({ ...formData, html: e.target.value })}
              placeholder="<p>Hi {{firstName}},</p><p>We have an update for you at {{companyName}}.</p>"
              className="w-full p-3 font-mono text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white rounded-xl shadow-md shadow-brand-500/20"
            >
              Save Template
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default TemplatesPage;
