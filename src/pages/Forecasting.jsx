import Skeleton from "../components/ui/Skeleton.jsx";
import { useEffect, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getDartsForecast } from "../services/api.js";
import { uniqueTooltipEntries } from "../utils/chart.js";
import "./forecasting.css";

const horizons = [
  { label: "Next week", days: 7 },
  { label: "Next month", days: 30 },
  { label: "Next quarter", days: 90 },
];

const money = (value) =>
  `PHP ${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
const exactMoney = (value) =>
  `PHP ${Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
const percentage = (value) =>
  value == null ? "N/A" : `${value > 0 ? "+" : ""}${Number(value).toFixed(1)}%`;

function dateLabel(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
  });
}

function ForecastTooltip({ active, payload, label }) {
  const entries = uniqueTooltipEntries(payload).filter(
    (point) => point.value != null,
  );
  if (!active || !entries.length) return null;
  return (
    <div className="forecast-tooltip">
      <strong>{label}</strong>
      {entries.map((point) => (
        <span key={point.dataKey} style={{ color: point.color }}>
          {point.name}: {exactMoney(point.value)}
        </span>
      ))}
    </div>
  );
}

export default function Forecasting() {
  const [selectedHorizon, setSelectedHorizon] = useState(30);
  const [forecastData, setForecastData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function loadForecast() {
      setLoading(true);
      setError("");
      try {
        const result = await getDartsForecast(90, controller.signal);
        if (!controller.signal.aborted) setForecastData(result);
      } catch (requestError) {
        if (!controller.signal.aborted)
          setError(requestError.message || "Unable to load the forecast.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadForecast();
    return () => controller.abort();
  }, [refreshKey]);

  const activeHorizon =
    horizons.find((item) => item.days === selectedHorizon) || horizons[1];
  const forecastPoints = forecastData?.forecast || [];
  const historyPoints = forecastData?.history || [];
  const selectedForecast = useMemo(
    () => (forecastData?.forecast || []).slice(0, selectedHorizon),
    [forecastData, selectedHorizon],
  );
  const projectedSales = selectedForecast.reduce(
    (sum, point) => sum + Number(point.sales || 0),
    0,
  );
  const previousSales = historyPoints
    .slice(-selectedHorizon)
    .reduce((sum, point) => sum + Number(point.sales || 0), 0);
  const growth = growthRate(selectedHorizon, projectedSales);
  const comparisonDays = Math.min(selectedHorizon, historyPoints.length);

  function growthRate(days, forecastTotal) {
    const comparison = historyPoints.slice(-days);
    const comparisonTotal = comparison.reduce(
      (sum, point) => sum + Number(point.sales || 0),
      0,
    );
    if (comparisonTotal <= 0 || comparison.length === 0) return null;

    if (comparison.length >= days) {
      return ((forecastTotal - comparisonTotal) / comparisonTotal) * 100;
    }

    const previousDailyAverage = comparisonTotal / comparison.length;
    const forecastDailyAverage = forecastTotal / days;
    return ((forecastDailyAverage - previousDailyAverage) / previousDailyAverage) * 100;
  }

  const chartData = useMemo(() => {
    const selectedHistory = (forecastData?.history || []).slice(-Math.max(30, selectedHorizon));
    const history = selectedHistory.map((point, index) => ({
      date: point.date,
      label: dateLabel(point.date),
      recorded: Number(point.sales || 0),
      forecast: index === selectedHistory.length - 1 && selectedForecast.length
        ? Number(point.sales || 0)
        : null,
    }));
    return [
      ...history,
      ...selectedForecast.map((point) => ({
        date: point.date,
        label: dateLabel(point.date),
        recorded: null,
        forecast: Number(point.sales || 0),
      })),
    ];
  }, [forecastData, selectedHorizon, selectedForecast]);

  const firstForecastLabel = selectedForecast.length
    ? dateLabel(selectedForecast[0].date)
    : undefined;
  const forecastByHorizon = (days) =>
    forecastPoints
      .slice(0, days)
      .reduce((sum, point) => sum + Number(point.sales || 0), 0);
  const growthByHorizon = (days) =>
    growthRate(days, forecastByHorizon(days));

  return (
    <section className="forecasting-page">
      <header className="forecasting-heading">
        <div>
          <h1>Forecasting</h1>
          <p>
            Expected sales based on this store's own history. Recorded sales
            stay separate from the prediction.
          </p>
        </div>
        <div
          className="forecasting-horizons"
          role="group"
          aria-label="Forecast period"
        >
          {horizons.map((item) => (
            <button
              key={item.days}
              type="button"
              className={selectedHorizon === item.days ? "is-selected" : ""}
              aria-pressed={selectedHorizon === item.days}
              onClick={() => setSelectedHorizon(item.days)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <div className="forecasting-metrics">
        <article className="forecast-metric">
          <span>Forecasted sales</span>
          <strong key={forecastData ? projectedSales : "loading"}>
            {loading ? <Skeleton>Loading forecast</Skeleton> : forecastData ? money(projectedSales) : "—"}
          </strong>
          <small>{`Next ${activeHorizon.days} days`}</small>
          <em
            className={
              growth == null
                ? "is-neutral"
                : growth >= 0
                  ? "is-positive"
                  : "is-negative"
            }
          >
            {percentage(growth)}
          </em>
        </article>
        <article className="forecast-metric">
          <span>Expected growth</span>
          <strong key={percentage(growth)}>{loading ? <Skeleton>Loading growth</Skeleton> : percentage(growth)}</strong>
          <small>
            {historyPoints.length >= selectedHorizon
              ? `Vs the previous ${activeHorizon.days} days`
              : historyPoints.length > 0 && previousSales > 0
                ? `Vs average daily sales over ${historyPoints.length} available days`
                : "Not enough recorded sales to estimate growth"}
          </small>
        </article>
        <article className="forecast-metric">
          <span>Forecast accuracy</span>
          <strong key={forecastData?.accuracy_percentage ?? "loading"}>
            {loading ? <Skeleton>Loading accuracy</Skeleton> : forecastData?.accuracy_percentage == null
              ? "N/A"
              : `${Number(forecastData.accuracy_percentage).toFixed(1)}%`}
          </strong>
          <small>
            {forecastData?.accuracy_method || "14-day historical holdout"}
          </small>
        </article>
      </div>

      <section
        className="forecasting-chart-panel"
        aria-label="Sales forecast chart"
      >
        <div className="forecasting-chart-heading">
          <h2>{`Recorded sales and the next ${activeHorizon.days} days`}</h2>
          <p>
            {forecastData?.history_status === "limited"
              ? "Limited history: the latest week is used as a temporary baseline."
              : `Forecast uses ${forecastData?.history_days || 90} days of recorded sales and weekly seasonality.`}
          </p>
          <div className="forecasting-legend">
            <span>
              <i className="legend-recorded" />
              Recorded
            </span>
            <span>
              <i className="legend-forecast" />
              Forecast
            </span>
          </div>
        </div>
        {loading ? (
          <div className="forecasting-chart-message" role="status">
            <Skeleton variant="chart">Calculating forecast…</Skeleton>
          </div>
        ) : error ? (
          <div
            className="forecasting-chart-message forecasting-error"
            role="alert"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setRefreshKey((value) => value + 1)}
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="forecasting-chart">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={chartData}
                margin={{ top: 10, right: 12, left: 8, bottom: 2 }}
              >
                <defs>
                  <linearGradient id="forecast-recorded-fade" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-blue)" stopOpacity={0.2} />
                    <stop offset="100%" stopColor="var(--chart-blue)" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="forecast-projection-fade" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--projection)" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="var(--projection)" stopOpacity={0} />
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
                  width={62}
                />
                <Tooltip content={<ForecastTooltip />} />
                {firstForecastLabel && (
                  <ReferenceLine
                    x={firstForecastLabel}
                    stroke="var(--grid-line)"
                    label={{
                      value: "Today",
                      position: "top",
                      fill: "var(--projection)",
                      fontSize: 9,
                    }}
                  />
                )}
                <Area
                  type="monotone"
                  dataKey="recorded"
                  fill="url(#forecast-recorded-fade)"
                  stroke="none"
                  tooltipType="none"
                  legendType="none"
                  activeDot={false}
                  connectNulls
                />
                <Area
                  type="monotone"
                  dataKey="forecast"
                  fill="url(#forecast-projection-fade)"
                  stroke="none"
                  tooltipType="none"
                  legendType="none"
                  activeDot={false}
                  connectNulls
                />
                <Line
                  type="monotone"
                  dataKey="recorded"
                  name="Recorded"
                  stroke="var(--chart-blue)"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 3 }}
                  connectNulls
                />
                <Line
                  type="monotone"
                  dataKey="forecast"
                  name="Forecast"
                  stroke="var(--projection)"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                  activeDot={{ r: 3 }}
                  connectNulls
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <div className="forecasting-insights">
        <article>
          <h3>Previous sales</h3>
          <p>
            {forecastData
              ? `${money(previousSales)} in the previous ${comparisonDays} days of recorded history.`
              : "Waiting for sales history."}
          </p>
        </article>
        <article>
          <h3>Seasonal trends</h3>
          <p>
            {forecastData?.history_status === "limited"
              ? "Weekly baseline is used until there is enough history to fit the Darts model."
              : "Weekly seasonality is included in the Darts model."}
          </p>
        </article>
        <article>
          <h3>Product demand</h3>
          <p>
            This forecast uses store-wide sales totals, not product-level
            demand.
          </p>
        </article>
        <article>
          <h3>Historical patterns</h3>
          <p>
            {forecastData?.accuracy_percentage == null
              ? "More sales history is needed to measure forecast accuracy."
              : `${Number(forecastData.accuracy_percentage).toFixed(1)}% ${forecastData.accuracy_method}.`}
          </p>
        </article>
      </div>

      <div
        className="forecasting-horizon-cards"
        aria-label="Sales forecast by period"
      >
        {horizons.map((item) => {
          const total = forecastByHorizon(item.days);
          const change = growthByHorizon(item.days);
          return (
            <button
              key={item.days}
              type="button"
              className={`forecast-horizon-card${selectedHorizon === item.days ? " is-selected" : ""}`}
              onClick={() => setSelectedHorizon(item.days)}
            >
              <span>{item.label}</span>
              <strong>{forecastData ? money(total) : "—"}</strong>
              <em
                className={
                  change == null
                    ? "is-neutral"
                    : change >= 0
                      ? "is-positive"
                      : "is-negative"
                }
              >
                {percentage(change)}
              </em>
            </button>
          );
        })}
      </div>
    </section>
  );
}
