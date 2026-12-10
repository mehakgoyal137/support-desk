import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';

function useAlertCount() {
  const [count, setCount] = useState(0);
  const refresh = useCallback(() => {
    api('/alerts/count').then((d) => setCount(d.count)).catch(() => {});
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 60_000); // deadlines pass with time, not only on clicks
    window.addEventListener('alerts:changed', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('alerts:changed', refresh);
    };
  }, [refresh]);
  return count;
}

export default function Layout() {
  const { user, logout } = useAuth();
  const alertCount = useAlertCount();

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">Support Desk</div>
        <nav>
          <NavLink to="/" end>Dashboard</NavLink>
          <NavLink to="/tickets">Queue</NavLink>
          <NavLink to="/mine">My tickets</NavLink>
          <NavLink to="/alerts">
            Alerts {alertCount > 0 && <span className="count-badge">{alertCount}</span>}
          </NavLink>
        </nav>
        <div className="user">
          <span>
            {user.name} <span className="role">{user.role}</span>
          </span>
          <button className="link" onClick={logout}>Sign out</button>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  );
}
