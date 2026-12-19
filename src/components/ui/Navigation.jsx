import { NavLink } from 'react-router-dom'
import {
  BarChart3,
  CreditCard,
  FileText,
  LayoutDashboard,
  Package,
  Truck,
  Settings,
  ShoppingCart,
  Sparkles,
} from 'lucide-react'
import './navigation.css'

const NAV_ICONS = {
  Dashboard: LayoutDashboard,
  Sales: ShoppingCart,
  Products: Package,
  Purchasing: Truck,
  Cashier: CreditCard,
  Analytics: BarChart3,
  Forecasting: Sparkles,
  Reports: FileText,
  Settings,
}

export default function Navigation({ name, route, compact }) {
  const Icon = NAV_ICONS[name]

  return (
    <NavLink
      className={({ isActive }) => `nav${isActive ? ' active' : ''}`}
      to={route}
      aria-label={name}
      title={compact ? name : undefined}
      end={route === '/admin'}
    >
      {Icon && <Icon className="nav-icon" aria-hidden="true" />}
      <span className="nav-label">{name}</span>
    </NavLink>
  )
}
