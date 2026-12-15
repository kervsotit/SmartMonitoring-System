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
import { uniqueTooltipEntries } from "../utils/chart.js";

function SalesTooltip({ active, payload, label }) {
  const entries = uniqueTooltipEntries(payload);
  if (!active || !entries.length) return null;

  return (
    <div className="dashboard-tooltip">
      <strong>{label}</strong>
      {entries.map((entry) => (
        <span key={entry.dataKey}>
          {entry.name}: ₱{Number(entry.value || 0).toLocaleString("en-PH", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
        </span>
      ))}
    </div>
  );
}

export default function DashboardChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height="100%" minHeight={190}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="dashboard-sales-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-blue)" stopOpacity={0.24} />
            <stop offset="100%" stopColor="var(--chart-blue)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--grid-line)" vertical={false} />
        <XAxis
          dataKey="label"
          tick={{ fontSize: 11, fill: "var(--muted)" }}
          axisLine={false}
          tickLine={false}
          interval="preserveStartEnd"
        />
        <YAxis
          tickFormatter={(value) =>
            `₱${Number(value).toLocaleString("en-PH", {
              notation: "compact",
              maximumFractionDigits: 1,
            })}`
          }
          tick={{ fontSize: 11, fill: "var(--muted)" }}
          axisLine={false}
          tickLine={false}
          width={56}
        />
        <Tooltip content={<SalesTooltip />} />
        <Area
          isAnimationActive={false}
          type="monotone"
          dataKey="current"
          fill="url(#dashboard-sales-fade)"
          stroke="none"
          tooltipType="none"
          legendType="none"
          activeDot={false}
        />
        <Line
          name="This period"
          isAnimationActive={false}
          type="monotone"
          dataKey="current"
          stroke="var(--chart-blue)"
          strokeWidth={3}
          dot={false}
        />
        <Line
          name="Previous period"
          isAnimationActive={false}
          type="monotone"
          dataKey="previous"
          stroke="var(--comparison)"
          strokeWidth={1.5}
          strokeDasharray="4 4"
          dot={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
