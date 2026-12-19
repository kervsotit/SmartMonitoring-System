import Skeleton from "../components/ui/Skeleton.jsx";
import { Banknote, Package, ReceiptText, ShoppingBag } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../hooks/useAuth.js";
import {
  getDashboardSummary,
  getDartsForecast,
  getProductPerformance,
  getRecentSales,
  getSalesPerformance,
  getStockAlerts,
} from "../services/api.js";
import "./dashboard.css";

const DashboardChart = lazy(() => import("./DashboardChart.jsx"));

const periods = [
  { label: "Last 7 days", value: "7d" },
  { label: "Last 30 days", value: "30d" },
  { label: "Last 90 days", value: "90d" },
];
const money = (value) =>
  `₱${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const shortDate = (value) =>
  value
    ? new Date(`${value}T00:00:00`).toLocaleDateString("en-PH", {
        month: "short",
        day: "numeric",
      })
    : "—";
const fullDate = (value) =>
  value
    ? new Date(`${value}T00:00:00`).toLocaleDateString("en-PH", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "—";

const loadAlerts = (_, signal) => getStockAlerts(signal);

export function StockAlerts() {
  const [revision, setRevision] = useState(1);
  const result = useDashboardSection(loadAlerts, revision);
  const alerts = result?.data;

  if (alerts === null || alerts?.summary.total === 0) return null;

  return (
    <section className="dashboard-panel stock-alerts" aria-label="Stock alerts">
      {result?.error ? (
        <>
          <p role="alert">Stock alerts could not be loaded.</p>
          <button type="button" onClick={() => {
            setRevision((value) => value + 1);
          }}>Retry</button>
        </>
      ) : alerts === undefined ? (
        <span role="status"><Skeleton>Checking stock levels</Skeleton></span>
      ) : (
        <>
          <div>
            <h2>Stock alerts</h2>
            <p>{alerts.summary.out_of_stock} out of stock · {alerts.summary.low_stock} low stock</p>
          </div>
          <ul>
            {alerts.data.map((item) => (
              <li key={item.id}>
                <span>{item.name}</span>
                <strong>{item.stock_quantity} left</strong>
              </li>
            ))}
          </ul>
          <Link to="/admin/products?view=stock&stock=reorder">
            Review all ({alerts.summary.total}) <span aria-hidden="true">→</span>
          </Link>
        </>
      )}
    </section>
  );
}

// Keep the current section visible while rechecking it after a tab switch.
function useDashboardSection(fetchSection, period) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (period == null) return;
    const controller = new AbortController();
    let loading = false;
    let lastRead = -Infinity;
    async function load() {
      if (loading || Date.now() - lastRead < 10_000) return;
      loading = true;
      try {
        const data = await fetchSection(period, controller.signal);
        if (!controller.signal.aborted) {
          lastRead = Date.now();
          setResult({ period, data });
        }
      } catch (error) {
        if (!controller.signal.aborted)
          setResult({ period, error: error.message || "Unable to load dashboard data." });
      } finally {
        loading = false;
      }
    }
    load();
    window.addEventListener("focus", load);
    return () => {
      controller.abort();
      window.removeEventListener("focus", load);
    };
  }, [fetchSection, period]);

  return result?.period === period ? result : null;
}

const loadRecent = (_, signal) => getRecentSales(signal);

export default function Dashboard() {
  const { user } = useAuth();
  const [period, setPeriod] = useState("30d");
  const summaryResult = useDashboardSection(getDashboardSummary, period);
  const trendResult = useDashboardSection(getSalesPerformance, period);
  const productsResult = useDashboardSection(getProductPerformance, period);
  const recentResult = useDashboardSection(loadRecent, "recent");
  const forecastResult = useDashboardSection(getDartsForecast, recentResult ? 30 : null);

  const summary = summaryResult?.data;
  const products = productsResult?.data?.products || [];
  const recent = recentResult?.data || [];
  const forecast = forecastResult?.data;
  const trend = (trendResult?.data?.current_period || []).map((point, index) => ({
    date: point.date,
    label: shortDate(point.date),
    current: Number(point.revenue || 0),
    previous: Number(trendResult.data.previous_period?.[index]?.revenue || 0),
  }));

  const change = trend.length
    ? trend.reduce((sum, point) => sum + point.current, 0)
    : 0;
  const prior = trend.reduce((sum, point) => sum + point.previous, 0);
  const growth = prior ? ((change - prior) / prior) * 100 : null;
  const date = new Date().toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const periodLabel = periods.find((item) => item.value === period)?.label;
  const hasForecast = forecastResult && !forecastResult?.error && forecast?.forecasted_sales != null;
  const showGrowth = hasForecast && forecast.growth_percentage != null;
  const stats = [
    {
      label: "Total sales",
      Icon: Banknote,
      value: money(summary?.total_sales),
      foot:
        growth == null
          ? "No previous period"
          : `${growth >= 0 ? "+" : ""}${growth.toFixed(1)}%`,
      positive: growth == null || growth >= 0,
    },
    {
      label: "Total orders",
      Icon: ReceiptText,
      value: Number(summary?.total_orders || 0).toLocaleString("en-PH"),
      foot: periodLabel,
    },
    {
      label: "Total products",
      Icon: Package,
      value: Number(summary?.total_products || 0).toLocaleString("en-PH"),
      foot: "Active in catalog",
    },
    {
      label: "Average sales",
      Icon: ShoppingBag,
      value: money(summary?.average_sales),
      foot: "Per order",
    },
  ];

  return (
    <div className="dashboard-page">
      <header className="dashboard-heading">
        <div>
          <h1>Good morning, {user?.name?.split(" ")[0] || "there"}</h1>
          <p>Data through {date}</p>
        </div>
        <div className="dashboard-periods" role="group" aria-label="Select dashboard period">
          {periods.map((item) => (
            <button
              key={item.value}
              type="button"
              className={period === item.value ? "is-selected" : ""}
              aria-pressed={period === item.value}
              onClick={() => setPeriod(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <StockAlerts />

      <div className="dashboard-overview">
        <section className="dashboard-stats" aria-label="Sales summary">
          {stats.map((stat) => (
            <article className="dashboard-stat" key={stat.label}>
              <h2>{stat.label}<stat.Icon size={17} aria-hidden="true" /></h2>
              <strong key={summaryResult ? stat.value : "loading"}>
                {summaryResult
                  ? summaryResult?.error
                    ? "Unavailable"
                    : stat.value
                  : <Skeleton>Loading...</Skeleton>}
              </strong>
              <p>
                <span>{stat.label === "Total sales" ? periodLabel : stat.foot}</span>
                {stat.label === "Total sales" &&
                  stat.foot !== "No previous period" && (
                    <b className={stat.positive ? "positive" : "negative"}>
                      {stat.foot}
                    </b>
                  )}
              </p>
            </article>
          ))}
        </section>
        {summaryResult?.error && (
          <p className="dashboard-error" role="alert">
            {summaryResult?.error}
          </p>
        )}
        <section className="dashboard-panel dashboard-forecast">
          <div>
            <h2>Forecasted sales</h2>
            <strong>
              {!forecastResult ? <Skeleton>Loading...</Skeleton> : hasForecast ? money(forecast.forecasted_sales) : "Unavailable"}
            </strong>
            {showGrowth && (
              <b
                className={
                  Number(forecast.growth_percentage) >= 0
                    ? "positive"
                    : "negative"
                }
              >
                {Number(forecast.growth_percentage) >= 0 ? "+" : ""}
                {Number(forecast.growth_percentage).toFixed(1)}%
              </b>
            )}
            <p className="dashboard-muted">Next 30 days</p>
          </div>
          {showGrowth && (
            <p className="dashboard-forecast-copy">
              Sales are expected to{" "}
              {Number(forecast?.growth_percentage || 0) >= 0
                ? "increase"
                : "decrease"}{" "}
              over the next month.
              {forecast?.accuracy_percentage != null
                ? ` Forecast accuracy is ${forecast.accuracy_percentage}%.`
                : ""}
            </p>
          )}
          {forecastResult?.error && (
            <p className="dashboard-error">{forecastResult?.error}</p>
          )}
          <Link to="/admin/forecasting" className="dashboard-forecast-link">
            Open forecasting <span aria-hidden="true">&rarr;</span>
          </Link>
        </section>
      </div>

      <section className="dashboard-panel dashboard-performance">
        <div className="dashboard-section-title">
          <h2>Sales performance</h2>
          <p>
            {growth == null
              ? "Daily sales for the selected period."
              : `Sales ${growth >= 0 ? "increased" : "decreased"} by ${Math.abs(growth).toFixed(1)}% compared with the previous period.`}
          </p>
        </div>
        <div className="dashboard-legend">
          <span>
            <i />
            This period
          </span>
          <span>
            <i />
            Previous period
          </span>
        </div>
        {trendResult?.error ? (
          <p className="dashboard-empty">{trendResult?.error}</p>
        ) : trendResult && !trend.length ? (
          <p className="dashboard-empty">No sales for this period.</p>
        ) : trendResult ? (
          <Suspense fallback={<p className="dashboard-empty"><Skeleton variant="chart">Loading chart...</Skeleton></p>}>
            <DashboardChart data={trend} />
          </Suspense>
        ) : (
          <p className="dashboard-empty"><Skeleton variant="chart">Loading sales performance…</Skeleton></p>
        )}
      </section>

      <section className="dashboard-product-section dashboard-panel">
        <div className="dashboard-section-title">
          <h2>Top selling products</h2>
          <p>{periodLabel}</p>
        </div>
        <div className="dashboard-table-wrap" tabIndex={0} role="region" aria-label="Top selling products">
          <table className="dashboard-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Product</th>
                <th className="numeric">Units</th>
                <th className="numeric">Revenue</th>
              </tr>
            </thead>
            <tbody>
              {productsResult?.error ? (
                <tr>
                  <td colSpan={4} className="dashboard-empty">
                    {productsResult?.error}
                  </td>
                </tr>
              ) : !productsResult ? (
                <tr>
                  <td colSpan={4} className="dashboard-empty">
                    <Skeleton variant="rows">Loading products…</Skeleton>
                  </td>
                </tr>
              ) : products.length ? (
                products.slice(0, 5).map((item, index) => (
                  <tr key={item.product_id}>
                    <td>{index + 1}</td>
                    <td>{item.product}</td>
                    <td className="numeric">
                      {Number(item.units_sold || 0).toLocaleString("en-PH")}
                    </td>
                    <td className="numeric">{money(item.revenue)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="dashboard-empty">
                    No product sales for this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="dashboard-recent-section dashboard-panel">
        <div className="dashboard-section-title">
          <h2>Recent sales</h2>
          <p>Latest transactions</p>
        </div>
        <div className="dashboard-table-wrap" tabIndex={0} role="region" aria-label="Recent sales">
          <table className="dashboard-table dashboard-recent-table">
            <thead>
              <tr>
                <th>Transaction</th>
                <th>Date</th>
                <th>Product</th>
                <th className="numeric">Qty</th>
                <th className="numeric">Total</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {recentResult?.error ? (
                <tr>
                  <td colSpan={6} className="dashboard-empty">
                    {recentResult?.error}
                  </td>
                </tr>
              ) : !recentResult ? (
                <tr>
                  <td colSpan={6} className="dashboard-empty">
                    <Skeleton variant="rows">Loading transactions…</Skeleton>
                  </td>
                </tr>
              ) : recent.length ? (
                recent.slice(0, 6).map((sale) => (
                  <tr key={sale.id}>
                    <td>
                      <Link to={`/admin/transaction/${sale.id}`}>
                        {sale.reference}
                      </Link>
                    </td>
                    <td>{fullDate(sale.date)}</td>
                    <td>
                      {(sale.products || []).length > 1
                        ? `${sale.products[0]} +${sale.products.length - 1} more`
                        : sale.products?.[0] || "—"}
                    </td>
                    <td className="numeric">{sale.quantity}</td>
                    <td className="numeric">{money(sale.total)}</td>
                    <td>
                      <span
                        className={`dashboard-status status-${sale.status}`}
                      >
                        {sale.status}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="dashboard-empty">
                    No recent transactions.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
