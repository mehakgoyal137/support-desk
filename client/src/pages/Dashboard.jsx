import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { STATUS_LABELS } from '../format';

const STATUS_COLORS = {
  new: '#7c3aed',
  open: '#10b981',
  pending: '#f59e0b',
  resolved: '#06b6d4',
  closed: '#94a3b8',
};

function Stat({ label, value, to, tone, hint, hero }) {
  return (
    <Link to={to} className={`card stat ${tone || ''} ${hero ? 'hero' : ''}`}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {hint && <span className={`stat-pill ${tone || ''}`}>{hint}</span>}
      </div>
      <div className="stat-value">{value}</div>
    </Link>
  );
}

// A plain SVG bar chart: eight bars don't justify a charting library.
function WeeklyChart({ weeks }) {
  const W = 640, H = 220, pad = { l: 34, r: 12, t: 18, b: 32 };
  const max = Math.max(1, ...weeks.map((w) => w.resolved));
  const innerW = W - pad.l - pad.r, innerH = H - pad.t - pad.b;
  const slot = innerW / weeks.length, barW = Math.min(34, slot * 0.56);
  const ticks = [0, Math.ceil(max / 2), max];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Tickets resolved per week, last 8 weeks">
      {ticks.map((t) => {
        const y = pad.t + innerH - (t / max) * innerH;
        return (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y} y2={y} className="grid" strokeDasharray="3 4" />
            <text x={pad.l - 8} y={y + 4} textAnchor="end" className="axis">{t}</text>
          </g>
        );
      })}
      {weeks.map((w, i) => {
        const h = (w.resolved / max) * innerH;
        const x = pad.l + i * slot + (slot - barW) / 2;
        const label = new Date(w.week_start).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
        const barClass = i % 2 === 0 ? 'bar emerald' : 'bar violet';
        return (
          <g key={w.week_start}>
            <rect x={x} y={pad.t + innerH - h} width={barW} height={Math.max(h, 2)} rx="6" className={barClass}>
              <title>{`Week of ${label}: ${w.resolved} resolved`}</title>
            </rect>
            {w.resolved > 0 && (
              <text x={x + barW / 2} y={pad.t + innerH - h - 6} textAnchor="middle" className="bar-label">{w.resolved}</text>
            )}
            <text x={x + barW / 2} y={H - 10} textAnchor="middle" className="axis">{label}</text>
          </g>
        );
      })}
    </svg>
  );
}

function StatusDonut({ byStatus, total }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const segments = Object.keys(STATUS_LABELS).map((s) => {
    const count = byStatus[s] || 0;
    const len = total ? (count / total) * c : 0;
    const seg = { key: s, count, len, offset, color: STATUS_COLORS[s] };
    offset += len;
    return seg;
  });

  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 120 120" className="donut" role="img" aria-label="Tickets by status breakdown">
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--track)" strokeWidth="14" />
        {segments.map((seg) =>
          seg.len > 0 ? (
            <circle
              key={seg.key}
              cx="60"
              cy="60"
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth="14"
              strokeDasharray={`${seg.len} ${c - seg.len}`}
              strokeDashoffset={-seg.offset}
              transform="rotate(-90 60 60)"
            />
          ) : null
        )}
        <text x="60" y="56" textAnchor="middle" className="donut-sub">Total</text>
        <text x="60" y="72" textAnchor="middle" className="donut-total">{total}</text>
      </svg>
      <div className="donut-legend">
        {segments.map((seg) => (
          <Link to={`/tickets?status=${seg.key}`} key={seg.key} className="legend-row">
            <span className="legend-dot" style={{ background: seg.color }} />
            <span>{STATUS_LABELS[seg.key]}</span>
            <span className="num muted">{total ? Math.round((seg.count / total) * 100) : 0}%</span>
          </Link>
        ))}
      </div>
    </div>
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
  const statusTotal = Object.values(data.byStatus).reduce((a, b) => a + b, 0);
  const safeTotal = statusTotal || 1;
  const rankedAgents = [...data.byAgent].sort((a, b) => b.resolved - a.resolved);
  const topResolved = Math.max(1, ...rankedAgents.map((a) => a.resolved + a.open + a.new));

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          {user.role === 'agent' && <p className="muted small">Showing your tickets and the unassigned queue</p>}
        </div>
        <div className="spacer" />
        <Link to="/tickets" className="button">View all tickets</Link>
      </div>

      <div className="stats">
        <Stat label="Open & New Queue" value={h.open} to="/tickets?status=new,open" hint="Active" hero />
        <Stat label="Pending on customer" value={h.pending} to="/tickets?status=pending" hint="Paused" />
        <Stat label="Resolved this week" value={h.resolvedThisWeek} to="/tickets?status=resolved" hint="Done" tone="ok" />
        <Stat label="Breaching SLA" value={h.breaching} to="/tickets?sla=breaching" hint={h.breaching ? 'Action' : 'Clear'} tone={h.breaching ? 'danger' : 'ok'} />
      </div>

      <div className="dash-main">
        <section className="card">
          <div className="card-head">
            <h2>Resolved per week</h2>
            <div className="chart-legend">
              <span><i className="dot emerald" /> Even weeks</span>
              <span><i className="dot violet" /> Odd weeks</span>
            </div>
          </div>
          <WeeklyChart weeks={data.resolvedPerWeek} />
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Team workload</h2>
            <Link to="/tickets" className="small">View queue</Link>
          </div>
          <div className="leaderboard">
            {rankedAgents.map((a, idx) => {
              const activeLoad = a.new + a.open + a.pending;
              const pct = Math.round(((a.resolved + a.open + a.new) / topResolved) * 100);
              return (
                <Link to={`/tickets?assignee=${a.id}`} key={a.id} className="leader-row">
                  <span className="rank-badge">#{idx + 1}</span>
                  <div className="leader-info">
                    <div className="leader-top">
                      <strong>{a.name}</strong>
                      <span className="small muted">{a.resolved} resolved · {activeLoad} active</span>
                    </div>
                    <div className="bar-track">
                      <span className="bar-fill" style={{ width: `${pct}%`, background: idx === 0 ? '#10b981' : '#7c3aed' }} />
                    </div>
                  </div>
                  {a.breaching > 0 && <span className="badge priority-urgent">{a.breaching} SLA</span>}
                </Link>
              );
            })}
          </div>
          {h.unassigned > 0 && (
            <p className="muted small" style={{ marginTop: 12, marginBottom: 0 }}>
              <Link to="/tickets?assignee=unassigned">{h.unassigned} new tickets are unassigned</Link>
            </p>
          )}
        </section>
      </div>

      <div className="grid-2">
        <section className="card">
          <h2>By status</h2>
          {Object.keys(STATUS_LABELS).map((s) => {
            const n = data.byStatus[s] || 0;
            return (
              <Link to={`/tickets?status=${s}`} key={s} className="status-row">
                <span className="status-name">{STATUS_LABELS[s]}</span>
                <span className="bar-track"><span className={`bar-fill status-${s}`} style={{ width: `${(n / safeTotal) * 100}%` }} /></span>
                <span className="num">{n}</span>
              </Link>
            );
          })}
        </section>

        <section className="card">
          <h2>Status distribution</h2>
          <StatusDonut byStatus={data.byStatus} total={statusTotal} />
        </section>
      </div>
    </div>
  );
}
