import React, { useState } from 'react';
import Modal from '../common/Modal';
import { PREBUILT_TEMPLATES } from '../../utils/templatesData';
import { Check, Sparkles, LayoutTemplate } from 'lucide-react';

const TemplateSelectorModal = ({ isOpen, onClose, onSelectTemplate }) => {
  const [selectedCategory, setSelectedCategory] = useState('All');

  const categories = ['All', ...new Set(PREBUILT_TEMPLATES.map((t) => t.category))];

  const filtered = selectedCategory === 'All'
    ? PREBUILT_TEMPLATES
    : PREBUILT_TEMPLATES.filter((t) => t.category === selectedCategory);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Choose an Email Template"
      subtitle="Select a high-converting pre-built email template with dynamic personalizations"
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Category Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all shrink-0 ${
                selectedCategory === cat
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Template Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[500px] overflow-y-auto pr-1">
          {filtered.map((tmpl) => (
            <div
              key={tmpl.id}
              className="border border-slate-200 rounded-2xl p-4 hover:border-brand-300 hover:shadow-card-hover transition-all bg-white flex flex-col justify-between group"
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-semibold text-brand-600 bg-brand-50 px-2 py-0.5 rounded-md">
                      {tmpl.category}
                    </span>
                    {tmpl.format === 'text' && (
                      <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-md">
                        Text Format
                      </span>
                    )}
                  </div>
                  <Sparkles className="w-3.5 h-3.5 text-accent-500 opacity-60" />
                </div>
                <h4 className="text-sm font-bold text-slate-900 group-hover:text-brand-600 transition-colors">
                  {tmpl.name}
                </h4>
                <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                  {tmpl.description}
                </p>
                <div className="mt-3 p-2 rounded-lg bg-slate-50 border border-slate-100 text-[11px] text-slate-600">
                  <span className="font-semibold text-slate-700">Subject: </span>
                  <span className="italic">{tmpl.subject}</span>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => {
                    onSelectTemplate(tmpl);
                    onClose();
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-brand-600 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Use This Template</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
};

export default TemplateSelectorModal;
