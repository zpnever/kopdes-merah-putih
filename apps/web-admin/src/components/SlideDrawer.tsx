"use client";

import { X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useRef } from "react";

interface SlideDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  description?: string;
  children: ReactNode;
}

/**
 * Slide-over drawer kanan aksesibel berbasis native `<dialog>` + `showModal()`,
 * CSS scroll-snap swipe dismissal, IntersectionObserver, dan backdrop scroll-driven
 * dengan fallback `scroll` listener untuk browser tanpa `animation-timeline: scroll()`.
 */
export function SlideDrawer({
  open,
  onClose,
  title,
  eyebrow,
  description,
  children,
}: SlideDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  const isClosingRef = useRef(false);
  const hasEnteredRef = useRef(false);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const requestSlideClose = useCallback(() => {
    const scroller = scrollerRef.current;
    const dialog = dialogRef.current;
    if (!dialog?.open || !scroller) {
      onCloseRef.current();
      return;
    }
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced || scroller.scrollLeft <= 1) {
      dialog.close();
      return;
    }
    scroller.scrollTo({ left: 0, behavior: "auto" });
  }, []);

  const handleNativeClose = useCallback(() => {
    if (dialogRef.current?.open) return;
    onCloseRef.current();
  }, []);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const scroller = scrollerRef.current;
    const sheet = sheetRef.current;
    if (!dialog || !scroller || !sheet) return;

    isClosingRef.current = false;
    hasEnteredRef.current = false;

    if (!dialog.open) {
      dialog.showModal();
    }

    // Fallback backdrop opacity ketika `animation-timeline: scroll()` belum tersedia
    const supportsTimeline =
      typeof CSS !== "undefined" && CSS.supports("animation-timeline: scroll()");
    const handleScroll = () => {
      if (!sheet.offsetWidth) return;
      const ratio = Math.min(1, Math.max(0, scroller.scrollLeft / sheet.offsetWidth));
      dialog.style.setProperty("--drawer-backdrop", ratio.toFixed(3));
    };
    if (!supportsTimeline) {
      dialog.style.setProperty("--drawer-backdrop", "0");
      scroller.addEventListener("scroll", handleScroll, { passive: true });
    }

    // Mulai dari posisi tertutup (left: 0), lalu scroll halus ke sheet kanan
    scroller.scrollTo({ left: 0, behavior: "instant" });

    let cancelled = false;
    let innerRafId = 0;
    const outerRafId = requestAnimationFrame(() => {
      innerRafId = requestAnimationFrame(() => {
        if (cancelled || !scrollerRef.current || !sheetRef.current) return;
        scrollerRef.current.scrollTo({
          left: sheetRef.current.offsetWidth,
          behavior: "auto",
        });
        if (!supportsTimeline) {
          handleScroll();
        }
        closeBtnRef.current?.focus({ preventScroll: true });
      });
    });

    // IntersectionObserver sebagai source of truth kapan drawer selesai tertutup via swipe/tombol
    const visibleThreshold = Math.min(0.02, 1 / Math.max(320, window.innerWidth));
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (!entry) return;
        if (entry.intersectionRatio >= 0.9) {
          hasEnteredRef.current = true;
          isClosingRef.current = false;
        } else if (
          entry.intersectionRatio < visibleThreshold &&
          (hasEnteredRef.current || isClosingRef.current) &&
          dialog.open
        ) {
          dialog.close();
        }
      },
      { root: dialog, threshold: [visibleThreshold, 0.9] },
    );
    observer.observe(sheet);

    const handleScrollEnd = () => {
      if (
        scroller.scrollLeft <= 1 &&
        (hasEnteredRef.current || isClosingRef.current) &&
        dialog.open
      ) {
        dialog.close();
      }
    };
    scroller.addEventListener("scrollend", handleScrollEnd);

    const handleCancel = (event: Event) => {
      if (event.cancelable) {
        event.preventDefault();
        requestSlideClose();
      }
    };
    dialog.addEventListener("cancel", handleCancel);

    return () => {
      cancelled = true;
      cancelAnimationFrame(outerRafId);
      cancelAnimationFrame(innerRafId);
      observer.disconnect();
      scroller.removeEventListener("scrollend", handleScrollEnd);
      dialog.removeEventListener("cancel", handleCancel);
      if (!supportsTimeline) {
        scroller.removeEventListener("scroll", handleScroll);
      }
    };
  }, [open, requestSlideClose]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClose={handleNativeClose}
      className="kopdes-drawer"
    >
      <div ref={scrollerRef} className="kopdes-drawer-scroller">
        <button
          type="button"
          tabIndex={-1}
          aria-label="Tutup panel samping"
          onClick={requestSlideClose}
          className="kopdes-drawer-spacer cursor-default border-0 bg-transparent p-0"
        />
        <div ref={sheetRef} className="kopdes-drawer-sheet">
          <div className="relative flex items-start justify-between gap-4 border-b border-line bg-elevated/75 px-6 py-4">
            <span className="absolute top-0 left-0 h-[2px] w-16 bg-brand" aria-hidden="true" />
            <div className="min-w-0">
              {eyebrow ? (
                <p className="mb-1 font-mono text-[11px] font-medium text-brand">{eyebrow}</p>
              ) : null}
              <h2
                id={titleId}
                className="font-display truncate text-2xl font-medium tracking-[-0.01em] text-ink"
              >
                {title}
              </h2>
              {description ? (
                <p id={descId} className="mt-1 text-xs leading-relaxed text-muted">
                  {description}
                </p>
              ) : null}
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={requestSlideClose}
              aria-label="Tutup panel"
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        </div>
      </div>
    </dialog>
  );
}
