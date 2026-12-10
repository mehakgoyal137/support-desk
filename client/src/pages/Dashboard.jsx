import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { STATUS_LABELS } from '../format';

function Stat({ label, value, to, tone }) {
  return (
    <Link to={to} className={`card stat ${tone || ''}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </Link>
  );
}

// A plain SVG bar chart: eight bars don't justify a charting library.
function WeeklyChart({ weeks }) {
  const W = 640, H = 220, pad = { l: 32, r: 12, t: 16, b: 32 };
  const max = Math.max(1, ...weeks.map((w) => w.resolved));
  const innerW = W - pad.l - pad.r, innerH = H - pad.t - pad.b;
  const slot = innerW / weeks.length, barW = slot * 0.6;
  const ticks = [0, Math.ceil(max / 2), max];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Tickets resolved per week, last 8 weeks">
      {ticks.map((t) => {
        const y = pad.t + innerH - (t / max) * innerH;
        return (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y} y2={y} className="grid" />
            <text x={pad.l - 6} y={y + 4} textAnchor="end" className="axis">{t}</text>
          </g>
        );
      })}
      {weeks.map((w, i) => {
        const h = (w.resolved / max) * innerH;
        const x = pad.l + i * slot + (slot - barW) / 2;
        const label = new Date(w.week_start).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
        return (
          <g key={w.week_start}>
            <rect x={x} y={pad.t + innerH - h} width={barW} height={h} rx="3" className="bar">
              <title>{`Week of ${label}: ${w.resolved} resolved`}</title>
            </rect>
            {w.resolved > 0 && (
              <text x={x + barW / 2} y={pad.t + innerH - h - 4} textAnchor="middle" className="bar-label">{w.resolved}</text>
            )}
            <text x={x + barW / 2} y={H - 10} textAnchor="middle" className="axis">{label}</text>
          </g>
        );
      })}
    </svg>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/dashboard').then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="error">{error}</div>;
  if (!data) return <div className="muted">Loading…</div>;
  const h = data.headline;
  const statusTotal = Object.values(data.byStatus).reduce((a, b) => a + b, 0) || 1;

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Dashboard</h1>
        {user.role === 'agent' && <span className="muted">Showing your tickets and the unassigned queue</span>}
      </div>

      <div className="stats">
        <Stat label="Open (incl. new)" value={h.open} to="/tickets?status=new,open" />
        <Stat label="Pending on customer" value={h.pending} to="/tickets?status=pending" />
        <Stat label="Resolved this week" value={h.resolvedThisWeek} to="/tickets?status=resolved" />
        <Stat label="Breaching response time" value={h.breaching} to="/tickets?sla=breaching" tone={h.breaching ? 'danger' : ''} />
      </div>

      <div className="grid-2">
        <section className="card">
          <h2>By status</h2>
          {Object.keys(STATUS_LABELS).map((s) => {
            const n = data.byStatus[s] || 0;
            return (
              <Link to={`/tickets?status=${s}`} key={s} className="status-row">
                <span className="status-name">{STATUS_LABELS[s]}</span>
                <span className="bar-track"><span className={`bar-fill status-${s}`} style={{ width: `${(n / statusTotal) * 100}%` }} /></span>
                <span className="num">{n}</span>
              </Link>
            );
          })}
        </section>

        <section className="card">
          <h2>By agent</h2>
          <table className="table compact">
            <thead>
              <tr><th>Agent</th><th>New</th><th>Open</th><th>Pending</th><th>Resolved</th><th>Breaching</th></tr>
            </thead>
            <tbody>
              {data.byAgent.map((a) => (
                <tr key={a.id}>
                  <td><Link to={`/tickets?assignee=${a.id}`}>{a.name}</Link></td>
                  <td>{a.new}</td><td>{a.open}</td><td>{a.pending}</td><td>{a.resolved}</td>
                  <td className={a.breaching ? 'text-danger' : ''}>{a.breaching}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {h.unassigned > 0 && (
            <p className="muted"><Link to="/tickets?assignee=unassigned">{h.unassigned} new tickets are unassigned</Link></p>
          )}
        </section>
      </div>

      <section className="card">
        <h2>Resolved per week (last 8 weeks)</h2>
        <WeeklyChart weeks={data.resolvedPerWeek} />
      </section>
    </div>
  );
}
