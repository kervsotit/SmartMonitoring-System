import { ChartNoAxesCombined, LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import ThemeToggle from '../components/ui/ThemeToggle.jsx';
import { Outlet, useLocation } from 'react-router-dom';
import Navigation from '../components/ui/Navigation';
import './index.css'
import { useState } from 'react';
import { useAuth } from '../hooks/useAuth.js';
import Button from '../components/ui/Buttons.jsx';
const ROUTES = [
    { name: "Dashboard", route: "/admin" },
    { name: "Sales", route: "/admin/sales" },
    { name: "Products", route: "/admin/products" },
    { name: "Purchasing", route: "/admin/purchasing" },
    { name: "Cashier", route: "/admin/cashier" },
    { name: "Analytics", route: "/admin/analytics" },
    { name: "Forecasting", route: "/admin/forecasting" },
    { name: "Reports", route: "/admin/reports" },
    { name: "Settings", route: "/admin/settings" },
]
export default function Authlayout() {
  const { user, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const [compact, setCompact] = useState(false);
  const location = useLocation();

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    await logout();
    setLoggingOut(false);
  }

  return (
    <section className={compact ? 'layout compact-nav' : 'layout'}>
      <header className="app-bar">
        <div className="sidebar-brand">
          <button
            className="nav-toggle"
            type="button"
            aria-controls="main-navigation"
            aria-expanded={!compact}
            aria-label={compact ? 'Expand navigation' : 'Collapse navigation'}
            title={compact ? 'Expand navigation' : 'Collapse navigation'}
            onClick={() => setCompact(!compact)}
          >
            {compact ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
          </button>
          <ChartNoAxesCombined size={22} aria-hidden="true" />
          <strong>SmartSales</strong>
          <span>BrightCorner Market</span>
        </div>
        <div className="account-menu">
          <ThemeToggle />
          <span className="account-avatar" aria-hidden="true">{(user?.name || 'U').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</span>
          <span className="account-details"><strong>{user?.name || 'Account'}</strong><small>{user?.role || 'Owner'}</small></span>
          <Button text={loggingOut ? '…' : <LogOut size={18} aria-hidden="true" />}
            className="logout-button" aria-label="Sign out" title="Sign out" onClick={handleLogout} disabled={loggingOut} />
        </div>
      </header>
      <nav id="main-navigation" className="sidebar-navigation" aria-label="Main navigation">
        {ROUTES.map(({ name, route }) => (
          <Navigation key={route} name={name} route={route} compact={compact} />
        ))}
      </nav>
      <main>
        <div
          key={location.pathname}
          className={`page-transition${location.pathname === '/admin/cashier' ? ' page-transition-cashier' : ''}`}
        >
          <Outlet />
        </div>
      </main>
    </section>
  );
}
