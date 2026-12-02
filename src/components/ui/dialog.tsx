"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * Accessible modal built on the native <dialog> element (focus trapping, Esc and
 * inert background for free). Renders as a bottom sheet on small screens.
 *
 * Focus goes back to whatever opened it when it closes, even if the dialog is unmounted rather than
 * closed. If that control has gone (say a book moved to another shelf, re-rendering its menu), the
 * control with the same `data-focus-key` takes it instead.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  className,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // What had focus when the dialog opened, and its data-focus-key (if any), to give focus back to.
  const opener = useRef<{ el: HTMLElement | null; key: string | undefined }>({ el: null, key: undefined });

  const restoreFocus = (dialog: HTMLDialogElement | null) =>
    // After React has re-rendered whatever the dialog changed.
    requestAnimationFrame(() => {
      if (dialog?.open && dialog.isConnected) return; // opened again meanwhile
      const active = document.activeElement;
      if (active && active !== document.body && !dialog?.contains(active)) return; // focus already went somewhere sensible
      const { el, key } = opener.current;
      const target = el?.isConnected ? el : key ? document.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`) : null;
      target?.focus({ preventScroll: true });
    });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      const active = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
      opener.current = { el: active, key: active?.closest<HTMLElement>("[data-focus-key]")?.dataset.focusKey };
      el.showModal();
    }
    if (!open && el.open) {
      el.close();
      restoreFocus(el);
    }
  }, [open]);

  // Parents often unmount a dialog instead of closing it ({x && <Dialog open />}): give focus back then too.
  useEffect(() => {
    const el = ref.current;
    return () => {
      restoreFocus(el);
    };
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby={titleId}
      className={cn(
        "dialog m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto border border-line-strong bg-card p-0 text-ink shadow-[var(--shadow-lift)] backdrop:bg-ink/40 backdrop:backdrop-blur-[1px]",
        "sm:m-auto sm:max-h-[88dvh] sm:rounded-[2px]",
        wide ? "sm:max-w-2xl" : "sm:max-w-lg",
        className,
      )}
    >
      {open && (
        <div className="relative px-5 pb-6 pt-5 sm:px-7 sm:pt-6">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line-strong sm:hidden" aria-hidden />
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id={titleId} className="text-2xl leading-tight">{title}</h2>
              {description && <p className="mt-1 text-sm text-ink-soft">{description}</p>}
            </div>
            <button type="button" onClick={onClose} className="-mr-2 -mt-1 rounded-full p-2 text-ink-soft hover:bg-paper-deep hover:text-ink" aria-label="Close">
              <X className="size-5" />
            </button>
          </div>
          <div className="mt-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}
