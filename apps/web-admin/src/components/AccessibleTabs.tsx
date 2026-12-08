"use client";

import { type ComponentType, type KeyboardEvent, useEffect, useId, useRef } from "react";

export interface TabDefinition<T extends string> {
  id: T;
  label: string;
  icon?: ComponentType<{ className?: string }>;
  badge?: string | number;
}

interface AccessibleTabsProps<T extends string> {
  ariaLabel: string;
  tabs: ReadonlyArray<TabDefinition<T>>;
  activeId: T;
  onChange: (id: T) => void;
  idPrefix?: string;
}

/**
 * Tablist satu baris aksesibel mengikuti panduan Modern Web Guidance:
 * - Memakai `focusgroup="tablist nomemory"` + `focusgroupstart` dengan fallback roving tabindex & tombol panah.
 * - Selection-by-activation (tekan Enter/Spasi/klik) karena perpindahan tab memuat data analitik on-demand.
 * - Horizontal scroll + edge fade berbasis scroll-driven animation (fallback `IntersectionObserver`).
 * - Tanpa `aria-controls`; panel terkait memakai `role="tabpanel"` dan `aria-labelledby={getTabDomId(...)}`.
 */
export function AccessibleTabs<T extends string>({
  ariaLabel,
  tabs,
  activeId,
  onChange,
  idPrefix,
}: AccessibleTabsProps<T>) {
  const autoId = useId();
  const prefix = idPrefix ?? autoId;
  const listRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Scroll tab aktif ke dalam viewport horizontal tablist tanpa menggeser halaman
  useEffect(() => {
    const idx = tabs.findIndex((t) => t.id === activeId);
    const btn = idx >= 0 ? btnRefs.current[idx] : null;
    if (btn && typeof btn.scrollIntoView === "function") {
      try {
        btn.scrollIntoView({
          block: "nearest",
          inline: "nearest",
          ...({ container: "nearest" } as Record<string, string>),
        });
      } catch {
        btn.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }
  }, [activeId, tabs]);

  // Fallback edge fade saat `animation-timeline: scroll()` tidak didukung browser
  useEffect(() => {
    const scroller = listRef.current;
    if (!scroller || tabs.length === 0 || typeof window === "undefined") return;
    if (typeof CSS !== "undefined" && CSS.supports("animation-timeline", "scroll()")) return;
    if (typeof IntersectionObserver === "undefined") return;

    const first = scroller.firstElementChild;
    const last = scroller.lastElementChild;
    if (!first || !last) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target === first) {
            scroller.classList.toggle("more-start", entry.intersectionRatio < 1);
          }
          if (entry.target === last) {
            scroller.classList.toggle("more-end", entry.intersectionRatio < 1);
          }
        }
      },
      { root: scroller, threshold: 1, rootMargin: "1px" },
    );
    observer.observe(first);
    observer.observe(last);
    return () => observer.disconnect();
  }, [tabs.length]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const len = tabs.length;
    if (len === 0) return;
    let targetIdx: number | null = null;
    if (event.key === "ArrowRight") targetIdx = (index + 1) % len;
    else if (event.key === "ArrowLeft") targetIdx = (index - 1 + len) % len;
    else if (event.key === "Home") targetIdx = 0;
    else if (event.key === "End") targetIdx = len - 1;

    if (targetIdx !== null) {
      event.preventDefault();
      btnRefs.current[targetIdx]?.focus();
    }
  };

  const tablistExtra = { focusgroup: "tablist nomemory" } as Record<string, unknown>;

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      {...tablistExtra}
      className="kopdes-tablist mb-6"
    >
      {tabs.map((tab, idx) => {
        const Icon = tab.icon;
        const selected = tab.id === activeId;
        const tabExtra = selected ? ({ focusgroupstart: "" } as Record<string, unknown>) : {};
        return (
          <button
            key={tab.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            id={`${prefix}-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            {...tabExtra}
            onClick={() => onChange(tab.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className="kopdes-tab"
          >
            {Icon ? <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
            <span>{tab.label}</span>
            {tab.badge !== undefined ? (
              <span className="rounded-full border border-line bg-elevated px-1.5 py-0.2 font-mono text-[10px] text-muted">
                {tab.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
