import Skeleton from "../components/ui/Skeleton.jsx";
import { useEffect, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  getDashboardSummary,
  getSalesByCategory,
  getSalesPerformance,
  getTopProducts,
  getProductPerformance,
} from "../services/api.js";
import { uniqueTooltipEntries } from "../utils/chart.js";
import "./analytics.css";

const periods = [
  { label: "This week", value: "7d" },
  { label: "This month", value: "30d" },
  { label: "Last 90 days", value: "90d" },
];

const money = (value) =>
  `PHP ${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const compactMoney = (value) =>
  `PHP ${Number(value || 0).toLocaleString("en-PH", {
    notation: "compact",
    maximumFractionDigits: 1,
  })}`;

function dateLabel(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
  });
}

function RevenueTooltip({ active, payload, label }) {
  const entries = uniqueTooltipEntries(payload);
  if (!active || !entries.length) return null;
  return (
    <div className="analytics-tooltip">
      <strong>{label}</strong>
      <span>{money(entries[0].value)}</span>
    </div>
  );
}

export default function Analytics() {
  const [selectedPeriod, setSelectedPeriod] = useState("30d");
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [trend, setTrend] = useState([]);
  const [previousTrend, setPreviousTrend] = useState(null);
  const [trendLoading, setTrendLoading] = useState(true);
  const [trendError, setTrendError] = useState("");
  const [categories, setCategories] = useState([]);
  const [categoryLoading, setCategoryLoading] = useState(true);
  const [categoryError, setCategoryError] = useState("");
  const [topProduct, setTopProduct] = useState(null);
  const [productLoading, setProductLoading] = useState(true);
  const [productError, setProductError] = useState("");
  const [performance, setPerformance] = useState([]);
  const [performanceLoading, setPerformanceLoading] = useState(true);
  const [performanceError, setPerformanceError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadSummary() {
      setLoading(true);
      setError("");
      try {
        const result = await getDashboardSummary(
          selectedPeriod,
          controller.signal,
        );
        if (!controller.signal.aborted) setSummary(result);
      } catch (err) {
        if (!controller.signal.aborted)
          setError(err.message || "Unable to load analytics.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadSummary();
    return () => controller.abort();
  }, [selectedPeriod]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadTrend() {
      setTrendLoading(true);
      setTrendError("");
      try {
        const result = await getSalesPerformance(
          selectedPeriod,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setPreviousTrend(
            (result.previous_period || []).map((point) =>
              Number(point.revenue || 0),
            ),
          );
          setTrend(
            (result.current_period || []).map((point) => ({
              ...point,
              label: dateLabel(point.date),
              revenue: Number(point.revenue || 0),
            })),
          );
        }
      } catch (err) {
        if (!controller.signal.aborted)
          setTrendError(err.message || "Unable to load the revenue trend.");
      } finally {
        if (!controller.signal.aborted) setTrendLoading(false);
      }
    }

    loadTrend();
    return () => controller.abort();
  }, [selectedPeriod]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadCategories() {
      setCategoryLoading(true);
      setCategoryError("");
      try {
        const result = await getSalesByCategory(
          selectedPeriod,
          controller.signal,
        );
        if (!controller.signal.aborted) setCategories(result.categories || []);
      } catch (err) {
        if (!controller.signal.aborted)
          setCategoryError(err.message || "Unable to load category sales.");
      } finally {
        if (!controller.signal.aborted) setCategoryLoading(false);
      }
    }

    loadCategories();
    return () => controller.abort();
  }, [selectedPeriod]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadTopProduct() {
      setProductLoading(true);
      setProductError("");
      try {
        const result = await getTopProducts(selectedPeriod, controller.signal);
        if (!controller.signal.aborted)
          setTopProduct(result.products?.[0] || null);
      } catch (err) {
        if (!controller.signal.aborted)
          setProductError(err.message || "Unable to load top products.");
      } finally {
        if (!controller.signal.aborted) setProductLoading(false);
      }
    }

    loadTopProduct();
    return () => controller.abort();
  }, [selectedPeriod]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadPerformance() {
      setPerformanceLoading(true);
      setPerformanceError("");
      try {
        const result = await getProductPerformance(
          selectedPeriod,
          controller.signal,
        );
        if (!controller.signal.aborted) setPerformance(result.products || []);
      } catch (err) {
        if (!controller.signal.aborted)
          setPerformanceError(
            err.message || "Unable to load product performance.",
          );
      } finally {
        if (!controller.signal.aborted) setPerformanceLoading(false);
      }
    }

    loadPerformance();
    return () => controller.abort();
  }, [selectedPeriod]);
  const maxProductRevenue = Math.max(
    ...performance.map((product) => Number(product.revenue)),
    0,
  );
  const currentRevenue = trend.reduce(
    (total, point) => total + point.revenue,
    0,
  );
  const priorRevenue =
    previousTrend?.reduce((total, value) => total + value, 0) ?? null;
  const revenueChange =
    priorRevenue > 0
      ? ((currentRevenue - priorRevenue) / priorRevenue) * 100
      : null;
  const trendReady = !trendLoading && !trendError && previousTrend !== null;
  const categoriesReady = !categoryLoading && !categoryError;
  const productReady = !productLoading && !productError;
  const insightsLoading = trendLoading || categoryLoading || productLoading;
  const insights = [];

  if (trendReady) {
    if (priorRevenue > 0) {
      const direction =
        revenueChange > 0
          ? "increased"
          : revenueChange < 0
            ? "decreased"
            : "was unchanged";
      insights.push(
        `Revenue ${direction} by ${Math.abs(revenueChange).toFixed(1)}% compared with the previous period.`,
      );
    } else if (currentRevenue > 0) {
      insights.push(
        `Revenue reached ${money(currentRevenue)}; there was no previous-period revenue to compare.`,
      );
    } else {
      insights.push("No revenue was recorded in either period.");
    }
  }
  if (categoriesReady && categories[0]) {
    const share = Number(categories[0].share).toLocaleString("en-PH", {
      maximumFractionDigits: 1,
    });
    insights.push(`${categories[0].category} generated ${share}% of revenue.`);
  }
  if (productReady && topProduct) {
    const units = Number(topProduct.units_sold).toLocaleString("en-PH");
    insights.push(
      `${topProduct.product} sold ${units} units for ${money(topProduct.revenue)}.`,
    );
  }
  const metrics = [
    { label: "Revenue", value: money(summary?.total_sales) },
    {
      label: "Orders",
      value: Number(summary?.total_orders || 0).toLocaleString("en-PH"),
    },
    { label: "Average order", value: money(summary?.average_sales) },
    {
      label: "Active products",
      value: Number(summary?.total_products || 0).toLocaleString("en-PH"),
    },
  ];

  return (
    <div className="analytics-page">
      <header className="analytics-heading">
        <div>
          <h1>Analytics</h1>
          <p>Review revenue and orders over a selected period.</p>
        </div>
        <div className="analytics-periods" aria-label="Select analytics period">
          {periods.map((period) => (
            <button
              key={period.value}
              type="button"
              className={selectedPeriod === period.value ? "is-selected" : ""}
              aria-pressed={selectedPeriod === period.value}
              onClick={() => setSelectedPeriod(period.value)}
            >
              {period.label}
            </button>
          ))}
        </div>
      </header>

      {error ? (
        <p className="analytics-error" role="alert">
          {error}
        </p>
      ) : (
        <section className="analytics-metrics" aria-label="Sales summary">
          {metrics.map((metric) => (
            <article className="analytics-metric" key={metric.label}>
              <h2>{metric.label}</h2>
              <p key={loading ? "loading" : metric.value} aria-live="polite">
                {loading ? <Skeleton>Loading...</Skeleton> : metric.value}
              </p>
              <span>
                {
                  periods.find((period) => period.value === selectedPeriod)
                    ?.label
                }
              </span>
            </article>
          ))}
        </section>
      )}

      <div className="analytics-visuals">
        <section
          className="analytics-panel analytics-trend-panel"
          aria-labelledby="analytics-trend-title"
        >
          <div className="analytics-panel-heading">
            <div>
              <h2 id="analytics-trend-title">Revenue trend</h2>
              <p>Daily sales over the selected period</p>
            </div>
          </div>
          {trendError ? (
            <p className="analytics-error" role="alert">
              {trendError}
            </p>
          ) : trendLoading ? (
            <p className="analytics-chart-message" role="status">
              <Skeleton variant="chart">Loading revenue trend...</Skeleton>
            </p>
          ) : (
            <div
              className="analytics-chart"
              role="img"
              aria-label="Daily revenue line chart"
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={trend}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="analytics-revenue-fade" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--chart-blue)" stopOpacity={0.24} />
                      <stop offset="100%" stopColor="var(--chart-blue)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--grid-line)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: "var(--muted)" }}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "var(--muted)" }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={compactMoney}
                    width={58}
                  />
                  <Tooltip content={<RevenueTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    fill="url(#analytics-revenue-fade)"
                    stroke="none"
                    tooltipType="none"
                    legendType="none"
                    activeDot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="revenue"
                    name="Revenue"
                    stroke="var(--chart-blue)"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section
          className="analytics-panel analytics-category-panel"
          aria-labelledby="analytics-category-title"
        >
          <div className="analytics-panel-heading">
            <div>
              <h2 id="analytics-category-title">Sales by category</h2>
              <p>Share of revenue for the selected period</p>
            </div>
          </div>
          {categoryError ? (
            <p className="analytics-error" role="alert">
              {categoryError}
            </p>
          ) : categoryLoading ? (
            <p className="analytics-chart-message" role="status">
              <Skeleton variant="rows">Loading category sales...</Skeleton>
            </p>
          ) : categories.length === 0 ? (
            <p className="analytics-chart-message">
              No category sales for this period.
            </p>
          ) : (
            <ul className="analytics-category-list">
              {categories.map((category, index) => (
                <li className="analytics-category-row" key={category.category}>
                  <div className="analytics-category-label">
                    <span>{category.category}</span>
                    <strong>
                      {Number(category.share).toLocaleString("en-PH", {
                        maximumFractionDigits: 1,
                      })}
                      %
                    </strong>
                  </div>
                  <div
                    className="analytics-category-track"
                    role="progressbar"
                    aria-label={`${category.category} revenue share`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Number(category.share)}
                  >
                    <span
                      className={`analytics-category-fill color-${index % 6}`}
                      style={{
                        width: `${Math.min(Number(category.share) || 0, 100)}%`,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <section
        className="analytics-panel analytics-insights-panel"
        aria-labelledby="analytics-insights-title"
      >
        <div className="analytics-panel-heading">
          <div>
            <h2 id="analytics-insights-title">Key insights</h2>
            <p>Highlights for the selected period</p>
          </div>
        </div>
        {insightsLoading ? (
          <p className="analytics-chart-message" role="status">
            <Skeleton variant="rows">Loading key insights...</Skeleton>
          </p>
        ) : (
          <>
            {(trendError || categoryError || productError) && (
              <p className="analytics-error" role="alert">
                Some insights could not be loaded.
              </p>
            )}
            {insights.length ? (
              <ul className="analytics-insights-list">
                {insights.map((insight) => (
                  <li key={insight}>{insight}</li>
                ))}
              </ul>
            ) : (
              <p className="analytics-chart-message">
                No insight data is available for this period.
              </p>
            )}
          </>
        )}
      </section>
      <section
        className="analytics-panel analytics-product-panel"
        aria-labelledby="analytics-product-title"
      >
        <div className="analytics-panel-heading">
          <div>
            <h2 id="analytics-product-title">Product performance</h2>
            <p>Top products by revenue for the selected period</p>
          </div>
        </div>
        {performanceError ? (
          <p className="analytics-error" role="alert">
            {performanceError}
          </p>
        ) : performanceLoading ? (
          <p className="analytics-chart-message" role="status">
            <Skeleton variant="rows">Loading product performance...</Skeleton>
          </p>
        ) : performance.length === 0 ? (
          <p className="analytics-chart-message">
            No product sales for this period.
          </p>
        ) : (
          <ol className="analytics-product-list">
            {performance.map((product) => {
              const revenue = Number(product.revenue || 0);
              const barWidth =
                maxProductRevenue > 0 ? (revenue / maxProductRevenue) * 100 : 0;
              return (
                <li className="analytics-product-row" key={product.product_id}>
                  <div className="analytics-product-name">
                    <strong>{product.product}</strong>
                    <span>{product.category}</span>
                  </div>
                  <div
                    className="analytics-product-track"
                    role="progressbar"
                    aria-label={`${product.product} revenue compared with the top product`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={barWidth}
                  >
                    <span style={{ width: `${barWidth}%` }} />
                  </div>
                  <strong className="analytics-product-revenue">
                    {money(revenue)}
                  </strong>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
