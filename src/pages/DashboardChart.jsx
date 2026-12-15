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
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="dashboard-sales-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563eb" stopOpacity={0.24} />
            <stop offset="100%" stopColor="#2563eb" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#edf0f4" vertical={false} />
        <XAxis
          dataKey="label"
          tick={{ fontSize: 9, fill: "#8a98ad" }}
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
          tick={{ fontSize: 9, fill: "#8a98ad" }}
          axisLine={false}
          tickLine={false}
          width={42}
        />
        <Tooltip content={<SalesTooltip />} />
        <Area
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
          type="monotone"
          dataKey="current"
          stroke="#2563eb"
          strokeWidth={2}
          dot={false}
        />
        <Line
          name="Previous period"
          type="monotone"
          dataKey="previous"
          stroke="#9aa9be"
          strokeWidth={1.5}
          strokeDasharray="4 4"
          dot={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
