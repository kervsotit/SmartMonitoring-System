import Skeleton from "../components/ui/Skeleton.jsx";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getSalesPerformance, getTopProducts } from "../services/api.js";
import { uniqueTooltipEntries } from "../utils/chart.js";
import "./reports.css";

const reportOptions = [
  "Daily sales",
  "Weekly sales",
  "Monthly sales",
  "Product performance",
  "Sales trend",
];

const money = (value) =>
  `PHP ${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function shortDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
  });
}

function ReportTooltip({ active, payload, label }) {
  const entries = uniqueTooltipEntries(payload);
  if (!active || !entries.length) return null;
  return (
    <div className="reports-tooltip">
      <strong>{label}</strong>
      {entries.map((entry) => (
        <span key={entry.dataKey} style={{ color: entry.color }}>
          {entry.name}: {money(entry.value)}
        </span>
      ))}
    </div>
  );
}

export default function Reports() {
  const [selectedReport, setSelectedReport] = useState("Monthly sales");
  const [salesData, setSalesData] = useState({ current: [], previous: [] });
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const forceRefresh = useRef(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const period = selectedReport === "Weekly sales" ? "7d" : "30d";
  const isProductReport = selectedReport === "Product performance";
  const isTrendReport = selectedReport === "Sales trend";
  const isMonthlyReport = selectedReport === "Monthly sales";

  useEffect(() => {
    const controller = new AbortController();
    const fresh = forceRefresh.current;
    forceRefresh.current = false;
    async function loadReport() {
      setLoading(true);
      setError("");
      try {
        if (isProductReport) {
          const result = await getTopProducts("30d", controller.signal, fresh);
          if (!controller.signal.aborted) setProducts(result.products || []);
        } else {
          const result = await getSalesPerformance(period, controller.signal, fresh);
          if (!controller.signal.aborted) {
            setSalesData({
              current: result.current_period || [],
              previous: result.previous_period || [],
            });
          }
        }
      } catch (err) {
        if (!controller.signal.aborted)
          setError(err.message || "Unable to load report.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadReport();
    return () => controller.abort();
  }, [isProductReport, period, refreshKey]);

  const { current: currentSales, previous: previousSales } = salesData;
  const chartData = useMemo(() => {
    if (isProductReport) return products;
    const daily = currentSales.map((point, index) => ({
      ...point,
      label: shortDate(point.date),
      previousRevenue: Number(previousSales[index]?.revenue || 0),
    }));
    if (!isMonthlyReport) return daily;
    const monthly = new Map();
    for (const point of daily) {
      const month = point.date.slice(0, 7);
      const bucket = monthly.get(month) || {
        date: `${month}-01`,
        label: new Date(`${month}-01T00:00:00`).toLocaleDateString("en-PH", {
          month: "short",
          year: "numeric",
        }),
        revenue: 0,
        previousRevenue: 0,
      };
      bucket.revenue += Number(point.revenue || 0);
      bucket.previousRevenue += Number(point.previousRevenue || 0);
      monthly.set(month, bucket);
    }
    return [...monthly.values()];
  }, [isProductReport, isMonthlyReport, products, currentSales, previousSales]);

  const salesTotal = currentSales.reduce(
    (sum, point) => sum + Number(point.revenue || 0),
    0,
  );
  const previousTotal = previousSales.reduce(
    (sum, point) => sum + Number(point.revenue || 0),
    0,
  );
  const reportDescription = isProductReport
    ? "Top products by units sold in the last 30 days."
    : isTrendReport
      ? "Compare daily sales with the previous period."
      : `${selectedReport} for the last ${period === "7d" ? "7" : "30"} days.`;

  function exportCsv() {
    const rows = isProductReport
      ? [
          ["Product", "Units sold", "Sales"],
          ...products.map((item) => [
            item.product,
            item.units_sold,
            item.revenue,
          ]),
        ]
      : isTrendReport
        ? [
            ["Period", "Sales"],
            ["Selected period", salesTotal.toFixed(2)],
            ["Previous period", previousTotal.toFixed(2)],
          ]
        : [
            [isMonthlyReport ? "Month" : "Date", "Sales"],
            ...chartData.map((point) => [
              isMonthlyReport ? point.label : point.date,
              Number(point.revenue || 0).toFixed(2),
            ]),
          ];
    const csv = rows
      .map((row) =>
        row
          .map((value) => `"${String(value).replaceAll('"', '""')}"`)
          .join(","),
      )
      .join("\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${selectedReport.toLowerCase().replaceAll(" ", "-")}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="reports-page">
      <header className="reports-heading">
        <h1>Reports</h1>
        <p>Choose a report to view its chart and summary.</p>
      </header>

      <div
        className="reports-options"
        role="group"
        aria-label="Choose a report"
      >
        {reportOptions.map((report) => (
          <button
            className={`reports-option${selectedReport === report ? " is-selected" : ""}`}
            type="button"
            key={report}
            aria-pressed={selectedReport === report}
            onClick={() => setSelectedReport(report)}
          >
            {report}
          </button>
        ))}
      </div>

      <div className="reports-actions">
        <button
          className="reports-generate"
          type="button"
          onClick={() => {
            forceRefresh.current = true;
            setRefreshKey((value) => value + 1);
          }}
          disabled={loading}
        >
          {loading ? "Generating..." : "Generate"}
        </button>
        <button
          className="reports-export"
          type="button"
          onClick={exportCsv}
          disabled={loading || Boolean(error)}
        >
          Export CSV
        </button>
      </div>

      <section
        className="reports-preview"
        aria-label={`${selectedReport} report`}
      >
        <div className="reports-preview-heading">
          <div>
            <h2>
              {selectedReport}
              {isProductReport
                ? " - Last 30 days"
                : ` - ${period === "7d" ? "Last 7 days" : "Last 30 days"}`}
            </h2>
            <p>
              {isMonthlyReport
                ? "Sales grouped by calendar month within the last 30 days."
                : reportDescription}
            </p>
          </div>
        </div>

        {error ? (
          <div className="reports-message reports-error" role="alert">
            {error}
          </div>
        ) : loading ? (
          <div className="reports-message" role="status">
            <Skeleton variant="chart">Loading report...</Skeleton>
          </div>
        ) : isProductReport && !products.length ? (
          <div className="reports-message">
            No product sales found for this period.
          </div>
        ) : !isProductReport && !currentSales.length ? (
          <div className="reports-message">No sales found for this period.</div>
        ) : (
          <>
            <div className="reports-chart">
              <ResponsiveContainer width="100%" height="100%">
                {isProductReport ? (
                  <BarChart
                    data={chartData}
                    margin={{ top: 12, right: 12, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid stroke="var(--grid-line)" vertical={false} />
                    <XAxis
                      dataKey="product"
                      tick={{ fontSize: 11, fill: "var(--muted)" }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "var(--muted)" }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      formatter={(value) => [`${value} units`, "Units sold"]}
                    />
                    <Bar
                      dataKey="units_sold"
                      name="Units sold"
                      fill="var(--chart-blue)"
                      radius={[5, 5, 0, 0]}
                    />
                  </BarChart>
                ) : (
                  <ComposedChart
                    data={chartData}
                    margin={{ top: 12, right: 12, left: 4, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="reports-revenue-fade" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--chart-blue)" stopOpacity={0.24} />
                        <stop offset="100%" stopColor="var(--chart-blue)" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="reports-previous-fade" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--comparison)" stopOpacity={0.16} />
                        <stop offset="100%" stopColor="var(--comparison)" stopOpacity={0} />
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
                      tickFormatter={(value) => `PHP ${value}`}
                    />
                    <Tooltip content={<ReportTooltip />} />
                    {isTrendReport && (
                      <Legend wrapperStyle={{ fontSize: 10 }} />
                    )}
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      fill="url(#reports-revenue-fade)"
                      stroke="none"
                      tooltipType="none"
                      legendType="none"
                      activeDot={false}
                    />
                    {isTrendReport && (
                      <Area
                        type="monotone"
                        dataKey="previousRevenue"
                        fill="url(#reports-previous-fade)"
                        stroke="none"
                        tooltipType="none"
                        legendType="none"
                        activeDot={false}
                      />
                    )}
                    <Line
                      type="monotone"
                      dataKey="revenue"
                      name="Selected period"
                      stroke="var(--chart-blue)"
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 4 }}
                    />
                    {isTrendReport && (
                      <Line
                        type="monotone"
                        dataKey="previousRevenue"
                        name="Previous period"
                        stroke="var(--comparison)"
                        strokeWidth={2}
                        dot={false}
                        activeDot={{ r: 4 }}
                      />
                    )}
                  </ComposedChart>
                )}
              </ResponsiveContainer>
            </div>

            <div className="reports-table-wrap">
              <table className="reports-table">
                {isProductReport ? (
                  <>
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th className="reports-number">Units sold</th>
                        <th className="reports-number">Sales</th>
                      </tr>
                    </thead>
                    <tbody>
                      {products.map((item) => (
                        <tr key={item.product_id}>
                          <td>{item.product}</td>
                          <td className="reports-number">{item.units_sold}</td>
                          <td className="reports-number">
                            {money(item.revenue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                ) : isTrendReport ? (
                  <>
                    <thead>
                      <tr>
                        <th>Period</th>
                        <th className="reports-number">Sales</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Selected period</td>
                        <td className="reports-number">{money(salesTotal)}</td>
                      </tr>
                      <tr>
                        <td>Previous period</td>
                        <td className="reports-number">
                          {money(previousTotal)}
                        </td>
                      </tr>
                    </tbody>
                  </>
                ) : (
                  <>
                    <thead>
                      <tr>
                        <th>{isMonthlyReport ? "Month" : "Date"}</th>
                        <th className="reports-number">Sales</th>
                      </tr>
                    </thead>
                    <tbody>
                      {chartData.map((point) => (
                        <tr key={point.date}>
                          <td>{isMonthlyReport ? point.label : new Date(
                            `${point.date}T00:00:00`,
                          ).toLocaleDateString("en-PH", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}</td>
                          <td className="reports-number">
                            {money(point.revenue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                )}
              </table>
            </div>
          </>
        )}
      </section>
    </section>
  );
}
