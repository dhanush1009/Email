import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar as CalendarIcon,
  Clock,
  ChevronLeft,
  ChevronRight,
  Plus,
  Send,
  XCircle,
  AlertCircle,
  CheckCircle2
} from 'lucide-react';
import { campaignService } from '../services/campaignService';
import { analyticsService } from '../services/analyticsService';
import { useNotification } from '../context/NotificationContext';
import { formatDate } from '../utils/formatters';

const SchedulerPage = () => {
  const [scheduledCampaigns, setScheduledCampaigns] = useState([]);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [loading, setLoading] = useState(true);
  const [systemHealth, setSystemHealth] = useState(null);

  const { success, error } = useNotification();

  const loadScheduled = async () => {
    setLoading(true);
    try {
      const [res, healthRes] = await Promise.all([
        campaignService.getCampaigns({ status: 'scheduled' }),
        analyticsService.getSystemHealth().catch(() => null)
      ]);
      setScheduledCampaigns(res.campaigns || []);
      if (healthRes) setSystemHealth(healthRes);
    } catch (err) {
      error(err.response?.data?.message || 'Failed to load scheduled campaigns.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadScheduled();
  }, []);

  const handleCancelSchedule = async (id) => {
    if (!window.confirm('Cancel this scheduled campaign send?')) return;
    try {
      await campaignService.cancelSchedule(id);
      success('Campaign schedule cancelled and reverted to draft.');
      loadScheduled();
    } catch (err) {
      error('Failed to cancel scheduled campaign.');
    }
  };

  // Calendar calculations
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const firstDayOfMonth = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const prevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
  const nextMonth = () => setCurrentDate(new Date(year, month + 1, 1));

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  // Map campaigns to day of month
  const campaignsByDay = {};
  scheduledCampaigns.forEach((camp) => {
    if (camp.scheduledAt) {
      const d = new Date(camp.scheduledAt);
      if (d.getFullYear() === year && d.getMonth() === month) {
        const day = d.getDate();
        if (!campaignsByDay[day]) campaignsByDay[day] = [];
        campaignsByDay[day].push(camp);
      }
    }
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
            <span>Email Scheduler & Calendar</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-purple-50 text-purple-700 border border-purple-200">
              Active Jobs
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Automated scheduled execution with timezone handling and job persistence.
          </p>
        </div>

        <Link
          to="/campaigns/new"
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-accent-600 hover:from-brand-700 hover:to-accent-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-md shadow-brand-500/25 transition-all self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Schedule Campaign</span>
        </Link>
      </div>

      {/* Main Grid: Calendar & Upcoming Runs List */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Calendar View (Requirement 9) */}
        <div className="lg:col-span-2 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-card">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-bold text-slate-900">
              {monthNames[month]} {year}
            </h2>

            <div className="flex items-center gap-1">
              <button
                onClick={prevMonth}
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 transition-colors"
                title="Previous month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setCurrentDate(new Date())}
                className="px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors"
              >
                Today
              </button>
              <button
                onClick={nextMonth}
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 transition-colors"
                title="Next month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Days Header */}
          <div className="grid grid-cols-7 gap-1 text-center font-semibold text-xs text-slate-400 uppercase tracking-wider mb-2">
            <div>Sun</div>
            <div>Mon</div>
            <div>Tue</div>
            <div>Wed</div>
            <div>Thu</div>
            <div>Fri</div>
            <div>Sat</div>
          </div>

          {/* Calendar Cells */}
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {/* Empty leading cells */}
            {Array.from({ length: firstDayOfMonth }).map((_, i) => (
              <div key={`empty-${i}`} className="min-h-[75px] sm:min-h-[90px] p-1.5 bg-slate-50/40 rounded-xl" />
            ))}

            {/* Days of month */}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const isToday =
                new Date().getDate() === day &&
                new Date().getMonth() === month &&
                new Date().getFullYear() === year;
              const dayCampaigns = campaignsByDay[day] || [];

              return (
                <div
                  key={`day-${day}`}
                  className={`min-h-[75px] sm:min-h-[90px] p-2 rounded-xl border transition-all ${
                    isToday
                      ? 'bg-brand-50/40 border-brand-300 ring-2 ring-brand-500/10'
                      : 'bg-white border-slate-200/80 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-bold ${
                        isToday ? 'text-brand-600' : 'text-slate-700'
                      }`}
                    >
                      {day}
                    </span>
                    {dayCampaigns.length > 0 && (
                      <span className="w-2 h-2 rounded-full bg-accent-500"></span>
                    )}
                  </div>

                  <div className="mt-1.5 space-y-1">
                    {dayCampaigns.map((camp) => (
                      <div
                        key={camp._id || camp.id}
                        className="text-[10px] p-1 rounded-md bg-purple-50 text-purple-700 font-semibold border border-purple-200 truncate"
                        title={`${camp.name} (${new Date(camp.scheduledAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`}
                      >
                        {camp.name}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Upcoming Scheduled Campaigns Queue */}
        <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-card flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-4">
              <Clock className="w-4 h-4 text-purple-600" />
              <h3 className="text-base font-bold text-slate-900">Upcoming Runs</h3>
            </div>

            <div className="space-y-3">
              {scheduledCampaigns.length > 0 ? (
                scheduledCampaigns.map((camp) => {
                  const id = camp._id || camp.id;
                  return (
                    <div
                      key={id}
                      className="p-3.5 rounded-xl border border-slate-200 hover:border-purple-300 bg-slate-50/50 hover:bg-white transition-all space-y-2 group"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-bold text-xs text-slate-900 group-hover:text-purple-600 transition-colors">
                          {camp.name}
                        </div>
                        <button
                          onClick={() => handleCancelSchedule(id)}
                          className="text-slate-400 hover:text-rose-600 p-0.5 rounded transition-colors"
                          title="Cancel schedule"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="text-[11px] text-slate-500">
                        {camp.subject}
                      </div>

                      <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-100 text-slate-600">
                        <span className="flex items-center gap-1 font-medium text-purple-700">
                          <Clock className="w-3 h-3" />
                          <span>
                            {formatDate(camp.scheduledAt, { includeTime: true })} ({camp.timezone || 'UTC'})
                          </span>
                        </span>
                        <span className="font-semibold text-slate-800">
                          {camp.totalRecipients || 0} contacts
                        </span>
                      </div>
                      {camp.scheduledAt && new Date(camp.scheduledAt) < new Date() && (
                        <div className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                          Overdue — awaiting worker pickup
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-10 text-xs text-slate-400">
                  <Clock className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                  <span>No scheduled campaigns queued.</span>
                </div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 flex items-center justify-between">
            <span>
              <span className="font-semibold text-slate-700">Cron & Redis Watchdog:</span>{' '}
              {systemHealth ? (
                systemHealth.redis?.connected ? (
                  <span className="text-emerald-700 font-semibold">Active (Upstash Redis)</span>
                ) : (
                  <span className="text-amber-700 font-semibold">
                    {systemHealth.redis?.mode === 'degraded-paused' ? 'Degraded (Redis Offline — Paused)' : 'Local In-Memory Fallback'}
                  </span>
                )
              ) : (
                'Checking...'
              )}
            </span>
            {systemHealth?.scheduler?.overdueScheduledCount > 0 && (
              <span className="text-amber-700 font-semibold">
                {systemHealth.scheduler.overdueScheduledCount} overdue
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SchedulerPage;
