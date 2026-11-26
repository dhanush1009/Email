import React from 'react';
import { Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Mail, Zap, CheckCircle2 } from 'lucide-react';

const AuthLayout = () => {
  const { user, loading } = useAuth();

  if (!loading && user) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Left Column: Form Card */}
      <div className="flex-1 flex flex-col justify-center px-4 sm:px-6 lg:px-20 py-12">
        <div className="sm:mx-auto sm:w-full sm:max-w-md">
          {/* Logo */}
          <div className="flex items-center gap-2.5 mb-8">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-brand-600 to-accent-600 flex items-center justify-center text-white shadow-md shadow-brand-500/25">
              <Mail className="w-5 h-5" />
            </div>
            <div className="font-extrabold text-2xl tracking-tight text-slate-900">
              Mail<span className="text-brand-600">Flow</span>
            </div>
          </div>

          <Outlet />
        </div>
      </div>

      {/* Right Column: Hero Graphic (hidden on mobile) */}
      <div className="hidden lg:flex flex-1 relative bg-gradient-to-br from-brand-700 via-brand-800 to-accent-900 text-white p-12 flex-col justify-between overflow-hidden">
        {/* Subtle decorative circles */}
        <div className="absolute -top-24 -right-24 w-96 h-96 bg-brand-500/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-96 h-96 bg-accent-500/20 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex items-center gap-2 text-brand-200 text-xs font-semibold uppercase tracking-wider">
          <Zap className="w-4 h-4 text-accent-400" />
          <span>Next-Gen Email Infrastructure</span>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <h2 className="text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight">
            Send bulk emails with 100% personalized precision.
          </h2>
          <p className="text-brand-100 text-sm leading-relaxed">
            Dynamic variable fallbacks, BullMQ background queues, scheduled calendar automations, and live recipient previews in one enterprise platform.
          </p>

          <div className="space-y-3 pt-2">
            {[
              'Personalized variables with dynamic fallback values',
              'Smart rate limiting & queue delivery',
              'Scheduled campaign execution with timezone support',
              'Real-time open & click engagement tracking'
            ].map((feat, i) => (
              <div key={i} className="flex items-center gap-2.5 text-xs font-medium text-brand-100">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{feat}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 text-xs text-brand-300">
          &copy; 2026 MailFlow Inc. All rights reserved.
        </div>
      </div>
    </div>
  );
};

export default AuthLayout;
