import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { notificationService } from '../../services/notificationService';
import { analyticsService } from '../../services/analyticsService';
import { API_BASE_URL } from '../../services/api';
import {
  Menu,
  Bell,
  Search,
  User,
  LogOut,
  Settings,
  ChevronDown,
  AlertCircle,
  CheckCircle2,
  Trash2,
  Check,
  Radio,
  Sparkles,
  ShieldAlert
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

const Header = ({ setIsMobileOpen }) => {
  const { user, token, logout } = useAuth();
  const { error: toastError, success: toastSuccess, info: toastInfo } = useNotification();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const [systemHealth, setSystemHealth] = useState(null);
  const eventSourceRef = useRef(null);
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  // Fetch notifications list
  const fetchNotifications = async () => {
    try {
      setLoadingNotifs(true);
      const data = await notificationService.getNotifications(20);
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch (err) {
      console.warn('Failed to load notifications:', err.message);
    } finally {
      setLoadingNotifs(false);
    }
  };

  // Mark single as read
  const handleMarkAsRead = async (id, e) => {
    e?.stopPropagation();
    try {
      await notificationService.markAsRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n._id === id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (err) {
      console.warn('Failed to mark read:', err.message);
    }
  };

  // Mark all as read
  const handleMarkAllAsRead = async () => {
    try {
      await notificationService.markAllAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      toastSuccess('All notifications marked as read.');
    } catch (err) {
      toastError('Failed to mark all as read.');
    }
  };

  // Delete notification
  const handleDeleteNotification = async (id, e) => {
    e?.stopPropagation();
    try {
      const target = notifications.find((n) => n._id === id);
      await notificationService.deleteNotification(id);
      setNotifications((prev) => prev.filter((n) => n._id !== id));
      if (target && !target.isRead) {
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
    } catch (err) {
      toastError('Failed to delete notification.');
    }
  };

  // Test Simulation: Trigger a simulated blocked email to verify real-time alert!
  const handleTestSimulation = async () => {
    try {
      await notificationService.testBlockedNotification({
        recipientEmail: 'blocked-user-' + Math.floor(Math.random() * 900 + 100) + '@spambox.net',
        campaignName: 'Client Outreach Campaign',
        reason: '550 5.7.1 Service unavailable; Recipient blocked by anti-spam policy'
      });
      fetchNotifications();
    } catch (err) {
      toastError('Failed to run test simulation.');
    }
  };

  // Initialize Real-time Server-Sent Events (SSE using single-use ticket) + Health Check + Polling Fallback
  useEffect(() => {
    if (!token) return;
    let isMounted = true;
    let es;

    const loadHealth = async () => {
      try {
        const h = await analyticsService.getSystemHealth();
        if (isMounted) setSystemHealth(h);
      } catch {}
    };

    const connectSse = async () => {
      try {
        const ticket = await notificationService.getSseTicket();
        if (!isMounted || !ticket) return;
        const base = String(API_BASE_URL || '/api').replace(/\/+$/, '');
        const sseUrl = `${base}/notifications/stream?ticket=${encodeURIComponent(ticket)}`;

        es = new EventSource(sseUrl);
        eventSourceRef.current = es;

        es.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data);

            if (payload.type === 'email_blocked') {
              const notif = payload.notification;

              toastError(
                `EMAIL BLOCKED: ${notif.recipientEmail} was blocked (${notif.reason || 'SMTP 550'}). Other emails continue sending.`,
                8000
              );

              setUnreadCount((c) => c + 1);
              setNotifications((prev) => [
                {
                  _id: notif._id || Date.now().toString(),
                  title: notif.title,
                  message: notif.message,
                  type: 'email_blocked',
                  severity: 'error',
                  recipientEmail: notif.recipientEmail,
                  campaignName: notif.campaignName,
                  isRead: false,
                  metadata: {
                    reason: notif.reason,
                    recipientEmail: notif.recipientEmail,
                    campaignName: notif.campaignName
                  },
                  createdAt: notif.createdAt || new Date()
                },
                ...prev
              ]);
            }
          } catch {}
        };
      } catch (err) {
        console.warn('[SSE] Stream initialization warning:', err.message);
      }
    };

    fetchNotifications();
    loadHealth();
    connectSse();

    const interval = setInterval(async () => {
      try {
        const count = await notificationService.getUnreadCount();
        if (isMounted) setUnreadCount(count);
      } catch {}
    }, 15000);

    const healthInterval = setInterval(loadHealth, 60000);

    return () => {
      isMounted = false;
      clearInterval(interval);
      clearInterval(healthInterval);
      if (es) es.close();
    };
  }, [token]);

  return (
    <header className="sticky top-0 z-30 h-16 bg-white/90 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between">
      {/* Left: Mobile Hamburger & Search */}
      <div className="flex items-center gap-3 sm:gap-4 flex-1 max-w-lg">
        <button
          onClick={() => setIsMobileOpen((prev) => !prev)}
          className="lg:hidden p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 focus:outline-none"
          aria-label="Toggle Navigation"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="relative w-full max-w-xs sm:max-w-sm hidden sm:block">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search campaigns, contacts, templates..."
            className="w-full pl-9 pr-4 py-1.5 text-xs sm:text-sm bg-slate-50/80 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 transition-all"
          />
        </div>
      </div>

      {/* Right: Quick Actions & Profile Dropdown */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Live Engine & Queue Health Badge (derived from /api/health, never hardcoded) */}
        {(() => {
          const isDegraded = systemHealth?.status === 'degraded' || systemHealth?.redis?.connected === false;
          const smtpMissing = systemHealth && !systemHealth.smtp?.configured && !user?.smtpSettings?.user;
          if (isDegraded) {
            return (
              <div
                className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-medium"
                title={systemHealth?.redis?.mode === 'degraded-paused' ? 'Redis disconnected: dispatches paused in production' : 'Queue running in local fallback mode (Redis offline)'}
              >
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
                <span>{systemHealth?.redis?.mode === 'degraded-paused' ? 'Redis Disconnected' : 'Queue Local Mode'}</span>
              </div>
            );
          }
          if (smtpMissing) {
            return (
              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-medium hover:bg-rose-100"
              >
                <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                <span>SMTP Not Configured</span>
              </button>
            );
          }
          return (
            <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
              <span>{systemHealth ? 'Engine Healthy' : 'Checking Engine...'}</span>
            </div>
          );
        })()}

        {/* Notifications Button & Dropdown Center */}
        <div className="relative">
          <button
            onClick={() => {
              setNotifOpen((prev) => !prev);
              if (!notifOpen) fetchNotifications();
            }}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 relative transition-colors focus:outline-none"
            title="Notifications & Block Alerts"
            aria-label="Notifications"
          >
            <Bell className={`w-4 h-4 ${unreadCount > 0 ? 'text-rose-600' : ''}`} />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 px-1.5 py-0.2 min-w-[18px] h-[18px] bg-rose-600 text-white rounded-full text-[10px] font-bold flex items-center justify-center animate-pulse shadow-sm">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {/* Notifications Dropdown Panel */}
          {notifOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setNotifOpen(false)}
              />
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-2xl border border-slate-200/90 py-2 z-40 animate-in fade-in-50 duration-150">
                {/* Header */}
                <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-900">Notifications</span>
                    {unreadCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-700">
                        {unreadCount} unread
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {unreadCount > 0 && (
                      <button
                        onClick={handleMarkAllAsRead}
                        className="text-[11px] text-brand-600 hover:text-brand-800 font-semibold px-2 py-1 rounded hover:bg-brand-50 transition-colors"
                      >
                        Mark all read
                      </button>
                    )}
                    <button
                      onClick={handleTestSimulation}
                      className="text-[10px] text-slate-500 hover:text-slate-800 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 font-medium transition-colors"
                      title="Simulate a sudden blocked email alert"
                    >
                      Test Alert
                    </button>
                  </div>
                </div>

                {/* Notifications List */}
                <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <div className="py-8 px-4 text-center">
                      <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2 opacity-80" />
                      <p className="text-xs font-semibold text-slate-700">No Block Alerts or Notifications</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Bulk email deliveries and mailbox monitoring are operating cleanly.
                      </p>
                    </div>
                  ) : (
                    notifications.map((n) => {
                      const isBlocked = n.type === 'email_blocked';
                      return (
                        <div
                          key={n._id}
                          className={`p-3.5 transition-colors flex items-start gap-3 ${
                            !n.isRead ? 'bg-rose-50/40' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="shrink-0 mt-0.5">
                            {isBlocked ? (
                              <div className="w-7 h-7 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center font-bold">
                                <ShieldAlert className="w-4 h-4" />
                              </div>
                            ) : (
                              <div className="w-7 h-7 rounded-lg bg-brand-100 text-brand-600 flex items-center justify-center font-bold">
                                <Bell className="w-4 h-4" />
                              </div>
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <h4 className="text-xs font-bold text-slate-900 truncate">
                                {n.recipientEmail ? `🚨 Blocked: ${n.recipientEmail}` : n.title}
                              </h4>
                              {!n.isRead && (
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-600 shrink-0"></span>
                              )}
                            </div>

                            <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                              {n.metadata?.reason || n.message}
                            </p>

                            {n.campaignName && (
                              <div className="text-[10px] text-slate-400 mt-1">
                                Campaign: <span className="font-medium text-slate-600">{n.campaignName}</span>
                              </div>
                            )}

                            {/* Continuous Delivery Reassurance */}
                            {isBlocked && (
                              <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-medium">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>Continuous send active (other emails not stopped)</span>
                              </div>
                            )}

                            <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-slate-100/60 text-[10px] text-slate-400">
                              <span>
                                {n.createdAt ? new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Recently'}
                              </span>
                              <div className="flex items-center gap-2">
                                {!n.isRead && (
                                  <button
                                    onClick={(e) => handleMarkAsRead(n._id, e)}
                                    className="text-brand-600 hover:text-brand-800 font-semibold"
                                  >
                                    Mark read
                                  </button>
                                )}
                                <button
                                  onClick={(e) => handleDeleteNotification(n._id, e)}
                                  className="text-slate-400 hover:text-rose-600"
                                  title="Delete notification"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* User Profile */}
        <div className="relative">
          <button
            onClick={() => setDropdownOpen((prev) => !prev)}
            className="flex items-center gap-2.5 p-1 sm:px-2 py-1 rounded-xl hover:bg-slate-100 transition-colors focus:outline-none"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-brand-600 to-accent-600 text-white font-semibold text-xs flex items-center justify-center shadow-sm">
              {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
            </div>
            <div className="hidden sm:block text-left">
              <div className="text-xs font-semibold text-slate-800 leading-tight">
                {user?.name || 'Administrator'}
              </div>
              <div className="text-[11px] text-slate-400 truncate max-w-[120px]">
                {user?.company || user?.email || 'MailFlow Pro'}
              </div>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
          </button>

          {dropdownOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setDropdownOpen(false)}
              />
              <div className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-xl border border-slate-100 py-1.5 z-40 animate-in fade-in-50 duration-150">
                <div className="px-4 py-2 border-b border-slate-100">
                  <p className="text-xs font-semibold text-slate-800">{user?.name || 'User'}</p>
                  <p className="text-[11px] text-slate-400 truncate">{user?.email || 'admin@mailflow.app'}</p>
                </div>

                <button
                  onClick={() => {
                    setDropdownOpen(false);
                    navigate('/settings');
                  }}
                  className="w-full px-4 py-2 text-xs text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <Settings className="w-3.5 h-3.5 text-slate-400" />
                  <span>Account & SMTP Settings</span>
                </button>

                <div className="my-1 border-t border-slate-100"></div>

                <button
                  onClick={() => {
                    setDropdownOpen(false);
                    handleLogout();
                  }}
                  className="w-full px-4 py-2 text-xs text-left text-rose-600 hover:bg-rose-50 flex items-center gap-2 font-medium"
                >
                  <LogOut className="w-3.5 h-3.5 text-rose-500" />
                  <span>Sign out</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
};

export default Header;
