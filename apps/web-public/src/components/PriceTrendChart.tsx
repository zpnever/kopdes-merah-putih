"use client";

import { formatRupiah } from "@kopdes/shared/format";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { type PublicTrenPoint, formatShortIsoDate } from "../lib/api.ts";

interface PriceTrendChartProps {
  series: PublicTrenPoint[];
  satuanBaku: string;
  loading?: boolean;
}

function formatAxisRp(value: number): string {
  if (value >= 1_000_000) return `Rp${(value / 1_000_000).toFixed(1)}jt`;
  if (value >= 1_000) return `Rp${Math.round(value / 1_000)}rb`;
  return `Rp${value}`;
}

export function PriceTrendChart({ series, satuanBaku, loading = false }: PriceTrendChartProps) {
  if (loading) {
    return (
      <div className="flex h-72 items-center justify-center rounded-[10px] border border-line bg-canvas/60 font-mono text-xs text-muted">
        Memuat grafik tren harga…
      </div>
    );
  }

  if (series.length === 0) {
    return (
      <div className="flex h-64 flex-col items-center justify-center rounded-[10px] border border-dashed border-line bg-canvas/50 p-6 text-center">
        <p className="text-sm font-semibold text-ink">Belum ada riwayat tren pada rentang ini</p>
        <p className="mt-1 max-w-sm text-xs text-muted">
          Coba pilih rentang waktu lebih panjang (30H, 90H, atau 1T) untuk melihat histori
          perbandingan harga.
        </p>
      </div>
    );
  }

  const hasPasar = series.some((s) => s.harga_pasar !== null);
  const hasAcuan = series.some((s) => s.harga_acuan !== null);

  return (
    <div className="h-80 w-full" role="img" aria-label="Grafik garis tren perbandingan harga">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={series} margin={{ top: 12, right: 20, left: 6, bottom: 8 }}>
          <CartesianGrid stroke="#E2D9C9" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="tanggal"
            tickFormatter={(val: string) => {
              const p = val.split("-");
              return p.length === 3 ? `${p[2]}/${p[1]}` : val;
            }}
            tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
            stroke="#C6BBAA"
          />
          <YAxis
            tickFormatter={(v: number) => formatAxisRp(v)}
            tick={{ fontSize: 11, fill: "#4C5A64", fontFamily: "var(--font-mono)" }}
            stroke="#C6BBAA"
            width={68}
            domain={["auto", "auto"]}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "#FFFDF9",
              border: "1px solid #DDD4C6",
              borderRadius: "10px",
              fontSize: "12px",
              boxShadow: "0 12px 28px -18px rgba(26,41,53,0.28)",
            }}
            labelFormatter={(label: string) => `Tanggal: ${formatShortIsoDate(label)}`}
            formatter={(value: unknown, name: string) => {
              if (typeof value !== "number") return ["—", name];
              return [`${formatRupiah(value)} / ${satuanBaku}`, name];
            }}
          />
          <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "10px" }} iconType="plainline" />
          <Line
            type="monotone"
            dataKey="harga_kopdes_baku"
            name="Harga Kopdes"
            stroke="#1A2935"
            strokeWidth={2.5}
            dot={{ r: series.length <= 15 ? 4 : 2, fill: "#1A2935" }}
            activeDot={{ r: 6, fill: "#1A2935" }}
          />
          {hasPasar ? (
            <Line
              type="monotone"
              dataKey="harga_pasar"
              name="Harga Pasar (PIHPS)"
              stroke="#5B8292"
              strokeWidth={2}
              strokeDasharray="6 4"
              dot={{ r: series.length <= 15 ? 3.5 : 0, fill: "#5B8292" }}
              connectNulls
            />
          ) : null}
          {hasAcuan ? (
            <Line
              type="stepAfter"
              dataKey="harga_acuan"
              name="HET / Acuan Resmi"
              stroke="#B8432E"
              strokeWidth={2}
              strokeDasharray="2 3"
              dot={false}
              connectNulls
            />
          ) : null}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
