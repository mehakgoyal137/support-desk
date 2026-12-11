import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, downloadCsv, notifyAlertsChanged } from '../api';
import { useAuth } from '../auth';
import { CATEGORIES, PRIORITIES, STATUS_LABELS, cap, formatDateTime } from '../format';
import { PriorityBadge, SlaBadge, StatusBadge } from '../components/Badges';

// Every filter lives in the URL, so a filtered view can be bookmarked, shared, or exported as-is.
// The server does the searching, filtering, sorting and paging; this page only renders one page.
export default function Queue({ mine = false }) {
  const { user } = useAuth();
  const isSupervisor = user.role === 'supervisor';
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [agents, setAgents] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [bulkAssignee, setBulkAssignee] = useState('');
  const [bulkResult, setBulkResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState(params.get('q') || '');

  const queryString = useMemo(() => {
    const p = new URLSearchParams(params);
    if (mine) p.set('scope', 'mine');
    return p.toString();
  }, [params, mine]);

  function load() {
    setError('');
    api(`/tickets?${queryString}`).then(setData).catch((e) => setError(e.message));
  }

  useEffect(load, [queryString]);
  useEffect(() => {
    api('/users?role=agent').then((d) => setAgents(d.users)).catch(() => {});
  }, []);
  useEffect(() => setSelected(new Set()), [queryString]);

  function setParam(key, value) {
    const p = new URLSearchParams(params);
    if (value === '' || value == null) p.delete(key);
    else p.set(key, value);
    if (key !== 'page') p.delete('page');
    setParams(p);
  }

  const statuses = (params.get('status') || '').split(',').filter(Boolean);
  function toggleStatus(s) {
    const next = statuses.includes(s) ? statuses.filter((x) => x !== s) : [...statuses, s];
    setParam('status', next.join(','));
  }

  function toggle(id) {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  }
  const allOnPage = data?.items.length > 0 && data.items.every((t) => selected.has(t.id));
  function toggleAll() {
    setSelected(allOnPage ? new Set() : new Set(data.items.map((t) => t.id)));
  }

  async function runBulk(action) {
    if (action === 'reassign' && !bulkAssignee) return;
    setBusy(true);
    try {
      const result = await api('/tickets/bulk', {
        method: 'POST',
        body: { action, ids: [...selected], assigneeId: action === 'reassign' ? Number(bulkAssignee) : undefined },
      });
      setBulkResult(result);
      setSelected(new Set());
      load();
      notifyAlertsChanged();
    } catch (e) {
      setBulkResult({ error: e.message });
    } finally {
      setBusy(false);
    }
  }

  const sort = params.get('sort') || 'created';
  const dir = params.get('dir') || 'desc';
  function sortBy(col) {
    const p = new URLSearchParams(params);
    p.set('sort', col);
    p.set('dir', sort === col && dir === 'desc' ? 'asc' : 'desc');
    setParams(p);
  }
  const arrow = (col) => (sort === col ? (dir === 'desc' ? ' ↓' : ' ↑') : '');

  return (
    <div className="stack">
      <div className="page-head">
        <h1>{mine ? 'My tickets' : 'Queue'}</h1>
        {mine && <span className="muted">Tickets where you are the primary assignee or a collaborator</span>}
        <div className="spacer" />
        <button type="button" onClick={() => downloadCsv(queryString).catch((e) => setError(e.message))}>
          Export CSV
        </button>
        <Link className="button primary" to="/tickets/new">
          + New ticket
        </Link>
      </div>

      <div className="card filters">
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            setParam('q', search.trim());
          }}
        >
          <input placeholder="Search subject and description…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button>Search</button>
        </form>
        <div className="chips">
          {Object.entries(STATUS_LABELS).map(([s, label]) => (
            <button key={s} type="button" className={`chip ${statuses.includes(s) ? 'on' : ''}`} onClick={() => toggleStatus(s)}>
              {label}
            </button>
          ))}
        </div>
        <div className="filter-row">
          <select value={params.get('priority') || ''} onChange={(e) => setParam('priority', e.target.value)}>
            <option value="">Any priority</option>
            {PRIORITIES.map((p) => <option key={p} value={p}>{cap(p)}</option>)}
          </select>
          <select value={params.get('category') || ''} onChange={(e) => setParam('category', e.target.value)}>
            <option value="">Any category</option>
            {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={params.get('assignee') || ''} onChange={(e) => setParam('assignee', e.target.value)}>
            <option value="">Any assignee</option>
            <option value="unassigned">Unassigned</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select value={params.get('sla') || ''} onChange={(e) => setParam('sla', e.target.value)}>
            <option value="">Any SLA state</option>
            <option value="breaching">Breaching</option>
            <option value="at_risk">At risk</option>
          </select>
          <select value={params.get('archived') || ''} onChange={(e) => setParam('archived', e.target.value)}>
            <option value="">Live tickets</option>
            <option value="only">Archived only</option>
            <option value="all">Live and archived</option>
          </select>
          {[...params.keys()].length > 0 && (
            <button type="button" className="clear-filters" onClick={() => { setSearch(''); setParams(new URLSearchParams()); }}>
              Clear filters
            </button>
          )}
        </div>
      </div>

      {isSupervisor && selected.size > 0 && (
        <div className="card bulk-bar">
          <strong>{selected.size} selected</strong>
          <select value={bulkAssignee} onChange={(e) => setBulkAssignee(e.target.value)}>
            <option value="">Reassign to…</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <button disabled={!bulkAssignee || busy} onClick={() => runBulk('reassign')}>Reassign</button>
          <button disabled={busy} onClick={() => runBulk('close')}>Close</button>
          <button className="link" onClick={() => setSelected(new Set())}>Clear selection</button>
        </div>
      )}

      {bulkResult && (
        <div className="card bulk-result">
          <div className="row">
            {bulkResult.error ? (
              <span className="error">{bulkResult.error}</span>
            ) : (
              <strong>
                Bulk {bulkResult.action}: {bulkResult.succeeded} succeeded, {bulkResult.failed} refused
              </strong>
            )}
            <div className="spacer" />
            <button className="link" onClick={() => setBulkResult(null)}>Dismiss</button>
          </div>
          {bulkResult.results && (
            <ul>
              {bulkResult.results.map((r) => (
                <li key={r.id} className={r.ok ? 'ok' : 'refused'}>
                  <Link to={`/tickets/${r.id}`}>#{r.id}</Link> {r.ok ? 'done' : `refused: ${r.reason}`}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && <div className="error">{error}</div>}

      <div className="card no-pad">
        <table className="table">
          <thead>
            <tr>
              {isSupervisor && <th className="check"><input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="Select all on page" /></th>}
              <th>#</th>
              <th>Subject</th>
              <th>Status</th>
              <th className="sortable" onClick={() => sortBy('priority')}>Priority{arrow('priority')}</th>
              <th>Assignee</th>
              <th>Response clock</th>
              <th className="sortable" onClick={() => sortBy('created')}>Created{arrow('created')}</th>
              <th className="sortable" onClick={() => sortBy('updated')}>Updated{arrow('updated')}</th>
            </tr>
          </thead>
          <tbody>
            {data?.items.map((t) => (
              <tr key={t.id} className={selected.has(t.id) ? 'selected' : ''}>
                {isSupervisor && <td className="check"><input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)} aria-label={`Select ticket ${t.id}`} /></td>}
                <td className="muted">{t.id}</td>
                <td>
                  <Link to={`/tickets/${t.id}`}>{t.subject}</Link>
                  <div className="muted small">{t.requester_name} · {CATEGORIES[t.category]}{t.archived_at ? ' · archived' : ''}</div>
                </td>
                <td><StatusBadge status={t.status} /></td>
                <td><PriorityBadge priority={t.priority} /></td>
                <td>{t.assignee_name || <span className="muted">Unassigned</span>}</td>
                <td><SlaBadge state={t.sla_state} remainingMs={t.sla_remaining_ms} /></td>
                <td className="small">{formatDateTime(t.created_at)}</td>
                <td className="small">{formatDateTime(t.updated_at)}</td>
              </tr>
            ))}
            {data && data.items.length === 0 && (
              <tr><td colSpan={9} className="center muted">No tickets match these filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {data && (
        <div className="pager">
          <span className="muted">
            {data.total} {data.total === 1 ? 'ticket' : 'tickets'} · page {data.page} of {data.totalPages}
          </span>
          <button disabled={data.page <= 1} onClick={() => setParam('page', data.page - 1)}>Previous</button>
          <button disabled={data.page >= data.totalPages} onClick={() => setParam('page', data.page + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}
