import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useTheme } from '../theme';

function useAlertCount() {
  const [count, setCount] = useState(0);
  const refresh = useCallback(() => {
    api('/alerts/count').then((d) => setCount(d.count)).catch(() => {});
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 60_000);
    window.addEventListener('alerts:changed', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('alerts:changed', refresh);
    };
  }, [refresh]);
  return count;
}

function Icon({ name }) {
  const paths = {
    home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
    queue: <path d="M4 6h16M4 12h16M4 18h10" />,
    mine: <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm13 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />,
    alerts: <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" />,
    plus: <path d="M12 5v14M5 12h14" />,
    moon: <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />,
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m21 21-4.35-4.35" />
      </>
    ),
  };
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const alertCount = useAlertCount();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');

  function submitSearch(e) {
    e.preventDefault();
    const q = search.trim();
    navigate(q ? `/tickets?q=${encodeURIComponent(q)}` : '/tickets');
  }

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <NavLink to="/" end className="brand-mark" title="Support Desk">
          <span>SD</span>
        </NavLink>

        <nav className="side-nav">
          <NavLink to="/" end className="side-link" title="Dashboard">
            <Icon name="home" />
            <span className="side-label">Dashboard</span>
          </NavLink>
          <NavLink to="/tickets" className="side-link" title="Queue">
            <Icon name="queue" />
            <span className="side-label">Queue</span>
          </NavLink>
          <NavLink to="/mine" className="side-link" title="My tickets">
            <Icon name="mine" />
            <span className="side-label">My tickets</span>
          </NavLink>
          <NavLink to="/alerts" className="side-link" title="Alerts">
            <Icon name="alerts" />
            <span className="side-label">Alerts</span>
            {alertCount > 0 && <span className="side-dot">{alertCount}</span>}
          </NavLink>
          <NavLink to="/tickets/new" className="side-link" title="New ticket">
            <Icon name="plus" />
            <span className="side-label">New ticket</span>
          </NavLink>
        </nav>

        <div className="theme-pill" role="group" aria-label="Color theme">
          <button
            type="button"
            className={theme === 'dark' ? 'theme-btn active' : 'theme-btn'}
            onClick={() => setTheme('dark')}
            title="Dark mode"
            aria-label="Dark mode"
          >
            <Icon name="moon" />
          </button>
          <button
            type="button"
            className={theme === 'light' ? 'theme-btn active' : 'theme-btn'}
            onClick={() => setTheme('light')}
            title="Light mode"
            aria-label="Light mode"
          >
            <Icon name="sun" />
          </button>
        </div>
      </aside>

      <div className="shell-body">
        <header className="topbar">
          <div className="brand">Support Desk</div>

          <form className="top-search" onSubmit={submitSearch}>
            <Icon name="search" />
            <input
              type="search"
              placeholder="Search tickets…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </form>

          <div className="user">
            <NavLink to="/tickets/new" className="button primary small-btn">
              + New ticket
            </NavLink>
            <div className="user-pill">
              <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
              <span className="user-meta">
                <strong>{user.name}</strong>
                <span className="role">{user.role}</span>
              </span>
            </div>
            <button type="button" className="link" onClick={logout}>
              Sign out
            </button>
          </div>
        </header>

        <main>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
