import { STATUS_LABELS, cap, slaText } from '../format';

export const StatusBadge = ({ status }) => <span className={`badge status-${status}`}>{STATUS_LABELS[status]}</span>;

export const PriorityBadge = ({ priority }) => <span className={`badge priority-${priority}`}>{cap(priority)}</span>;

export const SlaBadge = ({ state, remainingMs }) => (
  <span className={`badge sla-${state}`} title="Response clock">
    {slaText(state, remainingMs)}
  </span>
);
