"use client";

import { useEffect, useId, useRef } from "react";

/**
 * A dialog built on the native <dialog> element, so the browser traps focus, closes
 * on Escape and marks the page behind it inert. Content is only mounted while open,
 * so each opening starts with fresh form state.
 */
export default function Modal({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // A click on the dim backdrop lands on the <dialog> itself, not on its content.
        if (e.target === ref.current) onClose();
      }}
      className="m-auto max-h-[90vh] overflow-y-auto rounded-3xl border-0 bg-white p-0 text-[#111111] shadow-[0_25px_60px_rgba(0,0,0,0.3)] backdrop:bg-black/45"
      style={{ width: `min(94vw, ${wide ? "760px" : "560px"})` }}
    >
      {open && (
        <div className="p-6 sm:p-7">
          <div className="mb-5 flex items-start justify-between gap-4">
            <h2 id={titleId} className="text-xl font-extrabold tracking-tight">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mr-2 -mt-1 grid size-9 shrink-0 place-items-center rounded-full text-neutral-500 transition hover:bg-neutral-100 hover:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--org-accent)]"
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
