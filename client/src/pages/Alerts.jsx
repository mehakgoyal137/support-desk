import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, notifyAlertsChanged } from '../api';
import { formatDateTime, formatDuration } from '../format';
import { PriorityBadge, StatusBadge } from '../components/Badges';

export default function Alerts() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = () => api('/alerts').then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  async function ack(id) {
    setError('');
    try {
      await api(`/alerts/${id}/ack`, { method: 'POST' });
      await load();
      notifyAlertsChanged();
    } catch (e) {
      setError(e.message);
    }
  }

  if (!data) return error ? <div className="error">{error}</div> : <div className="muted">Loading…</div>;
  const now = Date.now();

  return (
    <div className="stack">
      <div className="page-head">
        <h1>SLA alerts</h1>
        <span className="muted">
          Tickets past their response target, or within {data.windowMinutes} minutes of it. Acknowledging clears an alert;
          it comes back if the ticket is reopened and breaches again.
        </span>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="card no-pad">
        <table className="table">
          <thead>
            <tr><th>Alert</th><th>Ticket</th><th>Status</th><th>Priority</th><th>Assignee</th><th>Deadline</th><th /></tr>
          </thead>
          <tbody>
            {data.alerts.map((a) => {
              const diff = new Date(a.sla_due_at).getTime() - now;
              return (
                <tr key={a.id}>
                  <td>
                    <span className={`badge sla-${a.kind}`}>
                      {a.kind === 'breached' ? `Breached ${formatDuration(diff)} ago` : `Due in ${formatDuration(diff)}`}
                    </span>
                  </td>
                  <td><Link to={`/tickets/${a.id}`}>#{a.id} {a.subject}</Link></td>
                  <td><StatusBadge status={a.status} /></td>
                  <td><PriorityBadge priority={a.priority} /></td>
                  <td>{a.assignee_name || <span className="muted">Unassigned</span>}</td>
                  <td className="small">{formatDateTime(a.sla_due_at)}</td>
                  <td>{a.can_acknowledge && <button onClick={() => ack(a.id)}>Acknowledge</button>}</td>
                </tr>
              );
            })}
            {data.alerts.length === 0 && (
              <tr><td colSpan={7} className="center muted">No active alerts. Nothing is at risk right now.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
