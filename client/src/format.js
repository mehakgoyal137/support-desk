export const STATUS_LABELS = { new: 'New', open: 'Open', pending: 'Pending', resolved: 'Resolved', closed: 'Closed' };
export const PRIORITIES = ['urgent', 'high', 'normal', 'low'];
export const CATEGORIES = { bug: 'Bug', billing: 'Billing', how_to: 'How do I', account: 'Account', other: 'Other' };

export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

export function formatDateTime(v) {
  if (!v) return '—';
  return new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function formatDuration(ms) {
  const abs = Math.abs(ms);
  const m = Math.round(abs / 60000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function slaText(state, remainingMs) {
  switch (state) {
    case 'breached':
      return `Breached ${formatDuration(remainingMs)} ago`;
    case 'at_risk':
      return `Due in ${formatDuration(remainingMs)}`;
    case 'ok':
      return `Due in ${formatDuration(remainingMs)}`;
    case 'paused':
      return remainingMs < 0 ? 'Paused (was breached)' : `Paused, ${formatDuration(remainingMs)} left`;
    default:
      return 'Clock stopped';
  }
}
