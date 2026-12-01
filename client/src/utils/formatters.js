/**
 * Formatters for dates, numbers, rates, and badges
 */

export const formatDate = (dateStr, options = {}) => {
  if (!dateStr) return '—';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '—';
    const { includeTime, ...restOptions } = options;
    return d.toLocaleDateString('en-US', {
      month: restOptions.month || 'short',
      day: restOptions.day || 'numeric',
      year: restOptions.year || 'numeric',
      hour: includeTime ? '2-digit' : undefined,
      minute: includeTime ? '2-digit' : undefined,
      ...restOptions
    });
  } catch {
    return '—';
  }
};

export const formatRelativeTime = (dateStr) => {
  if (!dateStr) return '—';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '—';
    const now = new Date();
    const diffMs = now - d;

    if (diffMs < 0) {
      const aheadSec = Math.floor(Math.abs(diffMs) / 1000);
      const aheadMin = Math.floor(aheadSec / 60);
      const aheadHour = Math.floor(aheadMin / 60);
      const aheadDay = Math.floor(aheadHour / 24);
      if (aheadMin < 1) return 'In <1m';
      if (aheadMin < 60) return `In ${aheadMin}m`;
      if (aheadHour < 24) return `In ${aheadHour}h`;
      if (aheadDay < 7) return `In ${aheadDay}d`;
      return formatDate(dateStr);
    }

    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);

    if (diffSec < 60) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    if (diffHour < 24) return `${diffHour}h ago`;
    if (diffDay < 7) return `${diffDay}d ago`;
    return formatDate(dateStr);
  } catch {
    return '—';
  }
};

export const formatNumber = (num = 0) => {
  const n = Number(num);
  return new Intl.NumberFormat('en-US').format(Number.isFinite(n) ? n : 0);
};

export const formatPercent = (rate = 0) => {
  const clean = Number(rate);
  return `${(Number.isFinite(clean) ? clean : 0).toFixed(1)}%`;
};

export const getStatusBadgeClass = (status = '') => {
  switch (status.toLowerCase()) {
    case 'completed':
    case 'sent':
    case 'delivered':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 ring-emerald-500/10';
    case 'sending':
    case 'in_progress':
    case 'processing':
      return 'bg-blue-50 text-blue-700 border-blue-200 ring-blue-500/10 animate-pulse';
    case 'scheduled':
      return 'bg-purple-50 text-purple-700 border-purple-200 ring-purple-500/10';
    case 'draft':
      return 'bg-slate-100 text-slate-700 border-slate-200 ring-slate-500/10';
    case 'paused':
      return 'bg-amber-50 text-amber-700 border-amber-200 ring-amber-500/10';
    case 'failed':
    case 'bounced':
      return 'bg-rose-50 text-rose-700 border-rose-200 ring-rose-500/10';
    case 'cancelled':
      return 'bg-gray-100 text-gray-600 border-gray-200 ring-gray-500/10';
    default:
      return 'bg-slate-50 text-slate-600 border-slate-200 ring-slate-500/10';
  }
};
