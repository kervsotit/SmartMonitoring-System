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
    { name: "Cashier", route: "/admin/cashier" },
    { name: "Analytics", route: "/admin/analytics" },
    { name: "Forecasting", route: "/admin/forecasting" },
    { name: "Reports", route: "/admin/reports" },
    { name: "Settings", route: "/admin/settings" },
]
export default function Authlayout() {
  const { user, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const location = useLocation();

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    await logout();
    setLoggingOut(false);
  }

  return (
    <section className='layout'>
        <aside className="app-sidebar">
            <div className="sidebar-brand">
              <strong>SmartSales</strong>
            </div>
            <p className="sidebar-store">BrightCorner Market</p>
            <nav className="sidebar-navigation" aria-label="Main navigation">
              {ROUTES.map((route) => (
                <Navigation key={route.route} name={route.name} route={route.route}/>
              ))}
            </nav>
            <div className="account-menu">
              <span className="account-avatar" aria-hidden="true">{(user?.name || 'U').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</span>
              <span className="account-details"><strong>{user?.name || 'Account'}</strong><small>{user?.role || 'Owner'}</small></span>
              <Button text={loggingOut ? '…' : '↪'}
                className="logout-button" aria-label="Sign out" title="Sign out" onClick={handleLogout} disabled={loggingOut} />
            </div>
        </aside>
        <main>
            <div
              key={location.pathname}
              className={`page-transition${location.pathname === '/admin/cashier' ? ' page-transition-cashier' : ''}`}
            >
              <Outlet/>
            </div>
        </main>
    </section>
  );
}
