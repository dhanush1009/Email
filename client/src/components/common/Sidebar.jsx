import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Send,
  PlusCircle,
  FileText,
  BarChart3,
  History,
  Calendar,
  Settings,
  Mail,
  Zap,
  HelpCircle,
  MessageSquareReply,
  Repeat,
  FileSpreadsheet,
  ShieldCheck
} from 'lucide-react';

const navItems = [
  { name: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { name: 'Contacts', path: '/contacts', icon: Users },
  { name: 'Email Verification', path: '/email-verification', icon: ShieldCheck },
  { name: 'Smart Excel Import', path: '/smart-import', icon: FileSpreadsheet },
  { name: 'Campaigns', path: '/campaigns', icon: Send },
  { name: 'Create Campaign', path: '/campaigns/new', icon: PlusCircle, highlight: true },
  { name: 'Reply Tracking', path: '/reply-tracking', icon: MessageSquareReply },
  { name: 'Follow-up Automation', path: '/follow-ups', icon: Repeat },
  { name: 'Templates', path: '/templates', icon: FileText },
  { name: 'Scheduler', path: '/scheduler', icon: Calendar },
  { name: 'Analytics', path: '/analytics', icon: BarChart3 },
  { name: 'Campaign History', path: '/history', icon: History },
  { name: 'Settings', path: '/settings', icon: Settings },
];

const Sidebar = ({ isMobileOpen, setIsMobileOpen }) => {
  const location = useLocation();

  return (
    <>
      {/* Mobile overlay backdrop */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 lg:hidden"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed top-0 left-0 z-40 h-screen w-64 bg-white border-r border-slate-200 flex flex-col justify-between transition-transform duration-300 ease-in-out lg:translate-x-0 ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col h-full">
          {/* Logo Brand Header */}
          <div className="h-16 flex items-center px-6 border-b border-slate-100 gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-brand-600 to-accent-600 flex items-center justify-center text-white shadow-md shadow-brand-500/20">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <div className="font-extrabold text-lg tracking-tight flex items-center gap-1.5 text-slate-900">
                <span>Mail</span>
                <span className="text-brand-600">Flow</span>
                <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded-full bg-brand-50 text-brand-700 border border-brand-200">
                  Pro
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium">Smart Automation Platform</p>
            </div>
          </div>

          {/* Nav List */}
          <div className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
            <div className="px-3 pb-2 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Main Menu
            </div>
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname === item.path || (item.path !== '/dashboard' && location.pathname.startsWith(item.path) && item.path !== '/campaigns/new');

              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  onClick={() => setIsMobileOpen(false)}
                  className={({ isActive: exactActive }) => {
                    const active = item.path === '/campaigns/new' ? exactActive : isActive;
                    return `group flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-sm transition-all duration-150 ${
                      item.highlight
                        ? active
                          ? 'bg-gradient-to-r from-brand-600 to-accent-600 text-white shadow-md shadow-brand-500/25'
                          : 'bg-brand-50 text-brand-700 hover:bg-brand-100/80 border border-brand-200/60'
                        : active
                        ? 'bg-brand-50/90 text-brand-700 font-semibold border border-brand-200/50'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`;
                  }}
                >
                  <Icon
                    className={`w-4 h-4 transition-transform duration-150 group-hover:scale-105 ${
                      item.highlight
                        ? 'text-brand-700'
                        : 'text-slate-400 group-hover:text-slate-600'
                    }`}
                  />
                  <span>{item.name}</span>
                </NavLink>
              );
            })}
          </div>

          {/* Footer Info Box */}
          <div className="p-4 border-t border-slate-100">
            <div className="p-3.5 rounded-xl bg-gradient-to-br from-brand-50/70 to-accent-50/50 border border-brand-100">
              <div className="flex items-center gap-2 text-brand-700 text-xs font-semibold mb-1">
                <Zap className="w-3.5 h-3.5" />
                <span>High Deliverability</span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed mb-2.5">
                Dynamic personalizations & queue worker active.
              </p>
              <div className="flex items-center justify-between text-[11px] text-slate-600 font-medium">
                <span>Sending Rate:</span>
                <span className="font-semibold text-emerald-600">Optimal</span>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
