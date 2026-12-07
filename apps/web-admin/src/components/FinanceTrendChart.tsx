"use client";

import { formatRupiah } from "@kopdes/shared/format";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { FinanceTrendPointDto } from "../lib/types.ts";

function formatShortRp(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1)}M`;
  if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}jt`;
  if (abs >= 1_000) return `${Math.round(val / 1_000)}rb`;
  return String(val);
}

export function FinanceTrendChart({
  data,
  height = 280,
}: {
  data: FinanceTrendPointDto[];
  height?: number;
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-56 items-center justify-center rounded-[10px] border border-dashed border-line bg-canvas/50 text-xs text-muted">
        Belum ada data tren keuangan pada periode ini.
      </div>
    );
  }

  return (
    <div
      style={{ width: "100%", height }}
      aria-label="Grafik tren pemasukan dan pengeluaran bulanan"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" vertical={false} />
          <XAxis
            dataKey="periode"
            tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
            axisLine={{ stroke: "var(--border-default)" }}
            tickLine={false}
          />
          <YAxis
            tickFormatter={formatShortRp}
            tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
            axisLine={false}
            tickLine={false}
            width={56}
          />
          <Tooltip
            formatter={(value: unknown, name: string) => [formatRupiah(Number(value ?? 0)), name]}
            contentStyle={{
              backgroundColor: "#FFFDF9",
              border: "1px solid var(--border-default)",
              borderRadius: "10px",
              fontSize: "12px",
            }}
          />
          <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
          <Bar
            dataKey="total_pemasukan"
            name="Pemasukan"
            fill="#5E7E57"
            radius={[4, 4, 0, 0]}
            maxBarSize={32}
          />
          <Bar
            dataKey="total_pengeluaran"
            name="Pengeluaran"
            fill="#B8432E"
            radius={[4, 4, 0, 0]}
            maxBarSize={32}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
