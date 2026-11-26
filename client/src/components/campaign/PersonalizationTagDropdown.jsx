import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, ChevronDown, Check } from 'lucide-react';
import { STANDARD_VARIABLES } from '../../utils/personalization';

/**
 * Variable Insertion Dropdown for Email Editor
 * Lets user click any variable to insert directly into subject or body at cursor position.
 */
const PersonalizationTagDropdown = ({ onInsertTag, customFields = [] }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('standard');
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelect = (tagKey, fallback = '') => {
    const variableSyntax = fallback ? `{{${tagKey}|${fallback}}}` : `{{${tagKey}}}`;
    onInsertTag(variableSyntax);
    setIsOpen(false);
  };

  return (
    <div className="relative inline-block" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-brand-50 to-accent-50 text-brand-700 hover:from-brand-100 hover:to-accent-100 border border-brand-200/80 shadow-sm transition-all"
        title="Insert dynamic personalization variable"
      >
        <Sparkles className="w-3.5 h-3.5 text-accent-600" />
        <span>Insert Variable</span>
        <ChevronDown className="w-3 h-3 text-brand-500" />
      </button>

      {isOpen && (
        <div className="absolute left-0 mt-1.5 w-72 bg-white rounded-xl shadow-xl border border-slate-200 py-2 z-50 animate-in fade-in duration-150">
          <div className="px-3 pb-2 border-b border-slate-100">
            <div className="text-xs font-bold text-slate-800">Dynamic Personalization</div>
            <p className="text-[11px] text-slate-500">Click to insert tag at cursor</p>
          </div>

          <div className="max-h-64 overflow-y-auto py-1">
            <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Recipient Variables
            </div>
            {STANDARD_VARIABLES.map((v) => (
              <button
                key={v.key}
                type="button"
                onClick={() => handleSelect(v.key)}
                className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between group transition-colors"
              >
                <div>
                  <div className="text-xs font-semibold text-slate-800 group-hover:text-brand-600">
                    {v.label}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {`{{${v.key}}}`} &bull; e.g. "{v.example}"
                  </div>
                </div>
                <span className="text-[10px] bg-brand-50 text-brand-700 px-1.5 py-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity">
                  Insert
                </span>
              </button>
            ))}

            {/* Custom Fields Section */}
            {customFields.length > 0 && (
              <>
                <div className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 border-t border-slate-100 mt-1">
                  Custom Contact Fields
                </div>
                {customFields.map((field) => (
                  <button
                    key={field}
                    type="button"
                    onClick={() => handleSelect(field)}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center justify-between group"
                  >
                    <span className="text-xs font-medium text-slate-700">{field}</span>
                    <span className="text-[10px] font-mono text-slate-400">{`{{${field}}}`}</span>
                  </button>
                ))}
              </>
            )}

            {/* Fallback helper tip */}
            <div className="mx-2 mt-2 p-2 rounded-lg bg-amber-50/70 border border-amber-200/80 text-[11px] text-amber-800 leading-snug">
              💡 <strong>Pro tip:</strong> Add fallback with vertical bar: <br />
              <code className="text-amber-900 bg-amber-100/60 px-1 rounded">
                {"{{firstName|Friend}}"}
              </code>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PersonalizationTagDropdown;
