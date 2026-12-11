import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { useTheme } from '../theme';

const DEMO = [
  ['Supervisor', 'supervisor@demo.test', 'Supervisor@123'],
  ['Agent', 'asha@demo.test', 'Agent@123'],
];

export default function Login() {
  const { user, login, register } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  function switchMode(next) {
    setMode(next);
    setError('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (mode === 'register') {
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(name, email, password);
      }
      navigate('/');
    } catch (err) {
      setError(
        err.message === 'Failed to fetch'
          ? 'Cannot reach the server. Wait a moment and try again.'
          : err.message
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <button
        type="button"
        className="login-theme-btn"
        onClick={toggleTheme}
        title="Toggle light/dark mode"
      >
        {theme === 'dark' ? '☀️ Light' : '🌙 Dark'}
      </button>
      <form className="card login-card" onSubmit={submit}>
        <div className="login-header">
          <div className="login-badge">SD</div>
          <div>
            <h1>Support Desk</h1>
            <p className="muted">Shared ticket queue & SLA workspace</p>
          </div>
        </div>

        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={mode === 'login' ? 'auth-tab active' : 'auth-tab'}
            onClick={() => switchMode('login')}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={mode === 'register' ? 'auth-tab active' : 'auth-tab'}
            onClick={() => switchMode('register')}
          >
            Create account
          </button>
        </div>

        {mode === 'register' && (
          <label>
            Full name
            <input
              type="text"
              placeholder="Asha Verma"
              value={name}
              onChange={(e) => setName(e.target.value)}
              minLength={2}
              maxLength={120}
              required
              autoFocus
            />
          </label>
        )}

        <label>
          Work email
          <input
            type="email"
            placeholder="name@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus={mode === 'login'}
          />
        </label>

        <label>
          Password
          <div className="password-wrap">
            <input
              type={showPassword ? 'text' : 'password'}
              placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={mode === 'register' ? 8 : undefined}
              required
            />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowPassword((v) => !v)}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </label>

        {mode === 'register' && (
          <label>
            Confirm password
            <input
              type={showPassword ? 'text' : 'password'}
              placeholder="Re-enter your password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </label>
        )}

        {error && <div className="error">{error}</div>}

        <button className="primary login-submit" disabled={busy}>
          {busy
            ? mode === 'login'
              ? 'Signing in…'
              : 'Creating account…'
            : mode === 'login'
              ? 'Sign in'
              : 'Create agent account'}
        </button>

        {mode === 'login' ? (
          <div className="demo">
            <span>Quick demo fill:</span>
            {DEMO.map(([role, e, p]) => (
              <button
                type="button"
                className="link"
                key={e}
                onClick={() => {
                  setEmail(e);
                  setPassword(p);
                  setError('');
                }}
              >
                {role}
              </button>
            ))}
          </div>
        ) : (
          <p className="muted auth-note">New accounts are created with the Support Agent role.</p>
        )}
      </form>
    </div>
  );
}
