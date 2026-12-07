"use client";

import { Bell, Check, CheckCheck } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "../../components/AppShell.tsx";
import { apiRequest } from "../../lib/api.ts";
import { useAuth } from "../../lib/auth-context.tsx";
import type { NotifikasiDto } from "../../lib/types.ts";

export default function NotifikasiPage() {
  const { user } = useAuth();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [items, setItems] = useState<NotifikasiDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ limit: "50" });
      if (unreadOnly) sp.set("unread_only", "true");
      const res = await apiRequest<NotifikasiDto[]>(`/notifikasi?${sp.toString()}`);
      setItems(res.data);
      const meta = res.meta as { unread_count?: number };
      setUnreadCount(meta.unread_count ?? 0);
    } finally {
      setLoading(false);
    }
  }, [unreadOnly]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const markRead = async (id: string) => {
    await apiRequest(`/notifikasi/${id}/baca`, { method: "PATCH" });
    await loadData();
  };

  const markAllRead = async () => {
    await apiRequest("/notifikasi/baca-semua", { method: "POST" });
    await loadData();
  };

  const getDeepLink = (n: NotifikasiDto): string | null => {
    if (!n.anomali_id) return null;
    if (user?.peran === "PEMERINTAH") return `/pemerintah/anomali/${n.anomali_id}`;
    if (user?.peran === "PENGURUS") return "/pengurus/anomali";
    return null;
  };

  return (
    <AppShell
      title="Notifikasi"
      subtitle={`${unreadCount} notifikasi belum dibaca.`}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setUnreadOnly((v) => !v)}
            className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              unreadOnly
                ? "border-brand bg-brand-soft text-brand"
                : "border-line bg-card text-muted hover:text-ink"
            }`}
          >
            {unreadOnly ? "Menampilkan: Belum Dibaca" : "Filter: Belum Dibaca"}
          </button>
          <button
            type="button"
            disabled={unreadCount === 0}
            onClick={() => void markAllRead()}
            className="kopdes-btn-secondary text-xs disabled:opacity-50"
          >
            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" /> Tandai Semua Dibaca
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        {loading ? (
          <div className="rounded-[12px] border border-line bg-card p-8 text-center text-xs text-muted">
            Memuat notifikasi…
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-[12px] border border-line bg-card p-10 text-center">
            <Bell className="h-8 w-8 text-subtle" aria-hidden="true" />
            <p className="mt-3 text-sm font-medium text-ink">Tidak ada notifikasi</p>
            <p className="mt-1 text-xs text-muted">
              {unreadOnly
                ? "Semua notifikasi telah dibaca."
                : "Notifikasi anomali, verifikasi bukti, dan RAB akan muncul di sini."}
            </p>
          </div>
        ) : (
          items.map((n) => {
            const link = getDeepLink(n);
            return (
              <div
                key={n.id}
                className={`flex flex-wrap items-start justify-between gap-4 rounded-[10px] border p-4 ${
                  n.dibaca ? "border-line bg-card" : "border-[#E3BFB6] bg-brand-soft/30"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {!n.dibaca ? (
                      <span className="h-2 w-2 rounded-full bg-brand" aria-label="Belum dibaca" />
                    ) : null}
                    <span className="font-mono text-[10px] font-semibold text-muted uppercase">
                      {n.tipe}
                    </span>
                    {n.kopdes_nama ? (
                      <span className="font-mono text-[10px] text-subtle">· {n.kopdes_nama}</span>
                    ) : null}
                    <span className="font-mono text-[10px] text-subtle">
                      · {new Date(n.waktu).toLocaleString("id-ID")}
                    </span>
                  </div>
                  <h2 className="mt-1 text-sm font-semibold text-ink">{n.judul}</h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">{n.pesan}</p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {link ? (
                    <Link
                      href={link}
                      onClick={() => {
                        if (!n.dibaca) void markRead(n.id);
                      }}
                      className="kopdes-btn-secondary px-3 py-1.5 text-xs"
                    >
                      Buka Detail
                    </Link>
                  ) : null}
                  {!n.dibaca ? (
                    <button
                      type="button"
                      onClick={() => void markRead(n.id)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-card px-3 py-1.5 text-xs font-medium text-muted hover:text-ink"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" /> Dibaca
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>
    </AppShell>
  );
}
