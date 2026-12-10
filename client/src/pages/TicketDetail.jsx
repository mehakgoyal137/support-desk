import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, notifyAlertsChanged } from '../api';
import { useAuth } from '../auth';
import { CATEGORIES, STATUS_LABELS, formatDateTime } from '../format';
import { PriorityBadge, SlaBadge, StatusBadge } from '../components/Badges';

const ACTION_LABELS = {
  open: { from: { new: 'Start work (Open)', pending: 'Back to Open', resolved: 'Reopen', closed: 'Reopen' } },
  pending: 'Waiting on customer (Pending)',
  resolved: 'Mark resolved',
  closed: 'Close',
};
const actionLabel = (to, from) => (to === 'open' ? ACTION_LABELS.open.from[from] : ACTION_LABELS[to]);

function describeEvent(e) {
  switch (e.type) {
    case 'created':
      return 'created the ticket';
    case 'edited':
      return `edited ${Object.keys(e.meta || {}).map((k) => k.replace('_', ' ')).join(', ')}` +
        (e.meta?.priority ? ` (priority ${e.meta.priority.from} → ${e.meta.priority.to})` : '');
    case 'status_changed':
      return (
        <>
          changed status <StatusBadge status={e.old_value} /> → <StatusBadge status={e.new_value} />
          {e.meta?.reason && <span className="muted"> ({e.meta.reason})</span>}
        </>
      );
    case 'reassigned':
      return e.old_user_name
        ? `reassigned from ${e.old_user_name} to ${e.new_user_name || 'nobody'}`
        : `assigned to ${e.new_user_name || 'nobody'}`;
    case 'reply_added':
      return (
        <>
          {e.reply_source === 'customer' ? 'logged a customer reply' : e.reply_internal ? 'added an internal note' : 'replied to the customer'}
          <div className="excerpt">“{e.reply_excerpt}”</div>
        </>
      );
    case 'collaborator_added':
      return `added ${e.new_user_name} as a collaborator`;
    case 'collaborator_removed':
      return `removed ${e.old_user_name} as a collaborator${e.meta?.reason ? ` (${e.meta.reason})` : ''}`;
    case 'archived':
      return 'archived the ticket';
    case 'restored':
      return 'restored the ticket from the archive';
    case 'alert_acknowledged':
      return `acknowledged the ${e.new_value === 'breached' ? 'SLA breach' : 'at-risk'} alert (cycle ${e.meta?.sla_cycle})`;
    default:
      return e.type;
  }
}

export default function TicketDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [agents, setAgents] = useState([]);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [reply, setReply] = useState({ body: '', kind: 'public' });
  const [assignee, setAssignee] = useState('');
  const [collaborator, setCollaborator] = useState('');
  const [tab, setTab] = useState('conversation');

  const load = () => api(`/tickets/${id}`).then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    api('/users?role=agent').then((d) => setAgents(d.users)).catch(() => {});
  }, [id]);

  // Runs an action, shows the server's message if it is refused, then reloads the ticket.
  async function act(path, body, method = 'POST') {
    setError('');
    setFlash('');
    try {
      await api(`/tickets/${id}${path}`, { method, body });
      await load();
      notifyAlertsChanged();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }

  async function acknowledge() {
    setError('');
    try {
      await api(`/alerts/${id}/ack`, { method: 'POST' });
      setFlash('Alert acknowledged.');
      await load();
      notifyAlertsChanged();
    } catch (e) {
      setError(e.message);
    }
  }

  async function sendReply(e) {
    e.preventDefault();
    const ok = await act('/replies', {
      body: reply.body,
      internal: reply.kind === 'internal',
      fromCustomer: reply.kind === 'customer',
    });
    if (ok) setReply({ body: '', kind: reply.kind });
  }

  if (!data) return error ? <div className="error">{error}</div> : <div className="muted">Loading…</div>;
  const { ticket: t, permissions: p, collaborators, replies, timeline } = data;
  const nonAssignees = agents.filter((a) => a.id !== t.assignee_id && !collaborators.some((c) => c.id === a.id));

  return (
    <div className="stack">
      <div className="page-head">
        <Link to="/tickets" className="muted">← Queue</Link>
      </div>

      {t.archived_at && (
        <div className="banner">
          This ticket is archived and hidden from the queue. {p.canArchive && <button onClick={() => act('/restore')}>Restore</button>}
        </div>
      )}

      <div className="detail">
        <div className="stack">
          <section className="card">
            <div className="row wrap">
              <h1 className="ticket-title">#{t.id} {t.subject}</h1>
              <div className="spacer" />
              {p.canEdit && <Link className="button" to={`/tickets/${t.id}/edit`}>Edit</Link>}
            </div>
            <div className="row wrap gap">
              <StatusBadge status={t.status} />
              <PriorityBadge priority={t.priority} />
              <SlaBadge state={t.sla_state} remainingMs={t.sla_remaining_ms} />
              <span className="muted small">{CATEGORIES[t.category]} · from {t.requester_name} &lt;{t.requester_email}&gt; · opened {formatDateTime(t.created_at)}</span>
            </div>
            {t.description && <p className="description">{t.description}</p>}
          </section>

          {error && <div className="error">{error}</div>}
          {flash && <div className="success">{flash}</div>}

          <div className="tabs">
            <button className={tab === 'conversation' ? 'on' : ''} onClick={() => setTab('conversation')}>Conversation ({replies.length})</button>
            <button className={tab === 'timeline' ? 'on' : ''} onClick={() => setTab('timeline')}>Timeline ({timeline.length})</button>
          </div>

          {tab === 'conversation' && (
            <section className="stack">
              {replies.length === 0 && <div className="muted">No replies yet.</div>}
              {replies.map((r) => (
                <article key={r.id} className={`card reply ${r.is_internal ? 'internal' : ''} ${r.source === 'customer' ? 'customer' : ''}`}>
                  <div className="reply-head">
                    <strong>{r.source === 'customer' ? t.requester_name : r.author_name}</strong>
                    <span className="tag">{r.source === 'customer' ? `Customer · logged by ${r.author_name}` : r.is_internal ? 'Internal note' : 'Reply to customer'}</span>
                    <span className="muted small">{formatDateTime(r.created_at)}</span>
                  </div>
                  <div className="reply-body">{r.body}</div>
                </article>
              ))}

              {p.canReply ? (
                <form className="card form" onSubmit={sendReply}>
                  <div className="row gap">
                    {[['public', 'Reply to customer'], ['internal', 'Internal note'], ['customer', 'Log customer reply']].map(([k, label]) => (
                      <label key={k} className="radio">
                        <input type="radio" name="kind" checked={reply.kind === k} onChange={() => setReply({ ...reply, kind: k })} /> {label}
                      </label>
                    ))}
                  </div>
                  <textarea rows={4} placeholder="Write a message…" value={reply.body} onChange={(e) => setReply({ ...reply, body: e.target.value })} required />
                  {reply.kind === 'customer' && t.status === 'pending' && (
                    <p className="muted small">Logging the customer's reply moves this ticket back to Open and resumes the clock.</p>
                  )}
                  <div className="row"><button className="primary">Add {reply.kind === 'internal' ? 'note' : 'reply'}</button></div>
                </form>
              ) : (
                <p className="muted">Only the assignee, collaborators and supervisors can reply.</p>
              )}
            </section>
          )}

          {tab === 'timeline' && (
            <section className="card">
              <p className="muted small">The timeline is append-only. Nobody, including supervisors, can edit or delete entries.</p>
              <ol className="timeline">
                {timeline.map((e) => (
                  <li key={e.id}>
                    <span className="muted small time">{formatDateTime(e.created_at)}</span>
                    <span><strong>{e.actor_name}</strong> {describeEvent(e)}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <aside className="stack">
          {p.canAcknowledge && (
            <section className="card alert-card">
              <strong>{t.sla_state === 'breached' ? 'Response time breached' : 'Response time at risk'}</strong>
              <button onClick={acknowledge}>Acknowledge alert</button>
            </section>
          )}

          <section className="card">
            <h3>Status</h3>
            <p className="muted small">Currently {STATUS_LABELS[t.status]}.</p>
            {p.allowedTransitions.length > 0 ? (
              <div className="stack tight">
                {p.allowedTransitions.map((to) => (
                  <button key={to} onClick={() => act('/status', { status: to })}>{actionLabel(to, t.status)}</button>
                ))}
              </div>
            ) : (
              <p className="muted small">
                {t.status === 'closed' ? `Closed tickets can only be reopened within ${data.reopenWindowDays} days.` : 'No status changes available to you.'}
              </p>
            )}
          </section>

          <section className="card">
            <h3>Assignee</h3>
            <p>{t.assignee_name || <span className="muted">Unassigned</span>}</p>
            {p.canClaim && (
              <button className="primary" onClick={() => act('/assign', { assigneeId: user.id })}>Pick up this ticket</button>
            )}
            {p.canReassign && (
              <div className="row gap">
                <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  <option value="">Reassign to…</option>
                  {agents.filter((a) => a.id !== t.assignee_id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <button disabled={!assignee} onClick={async () => (await act('/assign', { assigneeId: Number(assignee) })) && setAssignee('')}>Save</button>
              </div>
            )}
          </section>

          <section className="card">
            <h3>Collaborators</h3>
            {collaborators.length === 0 && <p className="muted small">None yet.</p>}
            <ul className="plain">
              {collaborators.map((c) => (
                <li key={c.id} className="row">
                  {c.name}
                  <div className="spacer" />
                  {p.canManageCollaborators && <button className="link" onClick={() => act(`/collaborators/${c.id}`, undefined, 'DELETE')}>Remove</button>}
                </li>
              ))}
            </ul>
            {p.canManageCollaborators && nonAssignees.length > 0 && (
              <div className="row gap">
                <select value={collaborator} onChange={(e) => setCollaborator(e.target.value)}>
                  <option value="">Add collaborator…</option>
                  {nonAssignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <button disabled={!collaborator} onClick={async () => (await act('/collaborators', { userId: Number(collaborator) })) && setCollaborator('')}>Add</button>
              </div>
            )}
          </section>

          {p.canArchive && !t.archived_at && (
            <section className="card">
              <h3>Archive</h3>
              <p className="muted small">Hides the ticket from every queue view. Its history is kept and it can be restored.</p>
              <button onClick={() => act('/archive')}>Archive ticket</button>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
