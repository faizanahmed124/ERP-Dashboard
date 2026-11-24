import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTooltip } from "../charts/ChartTooltip";
import { BUCKETS, fmtDate, fmtInt } from "./woFormat";
import type { DayPoint } from "./woModel";

function shortDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

/** Work orders raised per day, split by where each one stands now. */
export function DailyOrdersChart({ points }: { points: DayPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={points} margin={{ left: 0, right: 8, top: 8, bottom: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
        <XAxis
          dataKey="date"
          tickFormatter={shortDay}
          tick={{ fill: "var(--ink-muted)", fontSize: 10.5, fontFamily: "var(--font-mono)" }}
          axisLine={false}
          tickLine={false}
          interval="preserveStartEnd"
          minTickGap={24}
        />
        <YAxis
          allowDecimals={false}
          tick={{ fill: "var(--ink-muted)", fontSize: 10.5, fontFamily: "var(--font-mono)" }}
          axisLine={false}
          tickLine={false}
          width={30}
        />
        <Tooltip
          cursor={{ fill: "var(--surface-recessed)" }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as DayPoint;
            return (
              <ChartTooltip
                title={`${fmtDate(d.date)} · ${fmtInt(d.count)} ${d.count === 1 ? "order" : "orders"}`}
                rows={BUCKETS.filter((b) => d[b.key] > 0).map((b) => ({
                  label: b.label,
                  value: fmtInt(d[b.key]),
                  color: b.color,
                }))}
              />
            );
          }}
        />
        {[...BUCKETS].reverse().map((b) => (
          <Bar key={b.key} dataKey={b.key} name={b.label} stackId="orders" fill={b.color} isAnimationActive={false} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
