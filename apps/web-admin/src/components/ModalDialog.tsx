"use client";

import { X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useRef } from "react";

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
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const handleNativeClose = useCallback(() => {
    if (dialogRef.current?.open) return;
    onCloseRef.current();
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
      if ("closedBy" in HTMLDialogElement.prototype) return;

      const isOutside = (event: PointerEvent) => {
        const rect = dialog.getBoundingClientRect();
        return (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        );
      };

      let pressedOutside = false;
      const handlePointerDown = (event: PointerEvent) => {
        pressedOutside = isOutside(event);
      };
      const handlePointerUp = (event: PointerEvent) => {
        if (pressedOutside && isOutside(event)) {
          dialog.close();
        }
        pressedOutside = false;
      };

      dialog.addEventListener("pointerdown", handlePointerDown);
      dialog.addEventListener("pointerup", handlePointerUp);
      return () => {
        dialog.removeEventListener("pointerdown", handlePointerDown);
        dialog.removeEventListener("pointerup", handlePointerUp);
      };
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
      onClose={handleNativeClose}
      className={`kopdes-dialog ${maxWidthClass ?? ""}`}
    >
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        <div className="relative flex items-start justify-between gap-4 border-b border-line bg-elevated/70 px-6 py-4">
          <span className="absolute top-0 left-0 h-[2px] w-16 bg-brand" aria-hidden="true" />
          <div>
            <h2
              id={titleId}
              className="font-display text-2xl font-medium tracking-[-0.01em] text-ink"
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
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </dialog>
  );
}
