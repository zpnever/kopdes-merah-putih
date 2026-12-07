"use client";

import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  maxWidthClass?: string;
}

/**
 * Modal dialog aksesibel berbasis native `<dialog closedby="any">` & `showModal()`,
 * dilengkapi fallback light-dismiss Safari saat `HTMLDialogElement.prototype.closedBy`
 * belum tersedia (panduan Modern Web Guidance).
 */
export function ModalDialog({
  open,
  onClose,
  title,
  description,
  children,
  maxWidthClass,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
      if ("closedBy" in HTMLDialogElement.prototype) return;

      const handleBackdropClick = (event: MouseEvent) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!inside) {
          dialog.close();
        }
      };

      dialog.addEventListener("click", handleBackdropClick);
      return () => dialog.removeEventListener("click", handleBackdropClick);
    }

    if (dialog.open) {
      dialog.close();
    }
    return undefined;
  }, [open]);

  if (!open) return null;

  const dialogExtraProps = { closedby: "any" } as Record<string, unknown>;

  return (
    <dialog
      ref={dialogRef}
      {...dialogExtraProps}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClose={onClose}
      className={`kopdes-dialog ${maxWidthClass ?? ""}`}
    >
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <div className="relative flex items-start justify-between gap-4 border-b border-white/10 bg-[#10171e] px-6 py-4">
          <span className="absolute left-0 top-0 h-[2px] w-16 bg-brand" aria-hidden="true" />
          <div>
            <h2
              id={titleId}
              className="font-display text-2xl font-bold tracking-[0.03em] text-white uppercase"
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
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Tutup dialog"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] text-muted transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </dialog>
  );
}
