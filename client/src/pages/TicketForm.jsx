import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { CATEGORIES, PRIORITIES, cap } from '../format';

const EMPTY = { subject: '', description: '', requester_name: '', requester_email: '', priority: 'normal', category: 'how_to', assignee_id: '' };

export default function TicketForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [agents, setAgents] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user.role === 'supervisor') api('/users?role=agent').then((d) => setAgents(d.users));
    if (editing) {
      api(`/tickets/${id}`).then(({ ticket }) =>
        setForm({
          subject: ticket.subject,
          description: ticket.description,
          requester_name: ticket.requester_name,
          requester_email: ticket.requester_email,
          priority: ticket.priority,
          category: ticket.category,
        }),
      ).catch((e) => setError(e.message));
    }
  }, [id]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { ...form };
      if (editing) delete body.assignee_id;
      else body.assignee_id = body.assignee_id ? Number(body.assignee_id) : null;
      const res = await api(editing ? `/tickets/${id}` : '/tickets', { method: editing ? 'PATCH' : 'POST', body });
      navigate(`/tickets/${res.ticket.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="stack narrow">
      <div className="page-head">
        <h1>{editing ? `Edit ticket #${id}` : 'New ticket'}</h1>
      </div>
      <form className="card form" onSubmit={submit}>
        <label>
          Subject
          <input value={form.subject} onChange={set('subject')} maxLength={200} required />
        </label>
        <label>
          Description
          <textarea rows={6} value={form.description} onChange={set('description')} />
        </label>
        <div className="grid-2">
          <label>
            Requester name
            <input value={form.requester_name} onChange={set('requester_name')} required />
          </label>
          <label>
            Requester email
            <input type="email" value={form.requester_email} onChange={set('requester_email')} required />
          </label>
          <label>
            Priority
            <select value={form.priority} onChange={set('priority')}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{cap(p)}</option>)}
            </select>
          </label>
          <label>
            Category
            <select value={form.category} onChange={set('category')}>
              {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          {!editing && user.role === 'supervisor' && (
            <label>
              Assign to
              <select value={form.assignee_id} onChange={set('assignee_id')}>
                <option value="">Leave unassigned</option>
                {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          )}
        </div>
        {!editing && user.role === 'agent' && <p className="muted small">New tickets you create are assigned to you.</p>}
        {error && <div className="error">{error}</div>}
        <div className="row">
          <button className="primary" disabled={busy}>{editing ? 'Save changes' : 'Create ticket'}</button>
          <Link to={editing ? `/tickets/${id}` : '/tickets'}>Cancel</Link>
        </div>
      </form>
    </div>
  );
}
