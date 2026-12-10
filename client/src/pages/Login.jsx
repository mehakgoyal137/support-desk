import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';

const DEMO = [
  ['Supervisor', 'supervisor@demo.test', 'Supervisor@123'],
  ['Agent', 'asha@demo.test', 'Agent@123'],
];

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err.message === 'Failed to fetch' ? 'Cannot reach the server. If it was asleep, wait a minute and try again.' : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <form className="card login-card" onSubmit={submit}>
        <h1>Support Desk</h1>
        <p className="muted">Sign in to the shared ticket queue.</p>
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <div className="error">{error}</div>}
        <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <div className="demo">
          Demo accounts:
          {DEMO.map(([role, e, p]) => (
            <button type="button" className="link" key={e} onClick={() => { setEmail(e); setPassword(p); }}>
              {role}
            </button>
          ))}
        </div>
      </form>
    </div>
  );
}
