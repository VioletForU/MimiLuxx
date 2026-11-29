"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Icon } from "./Icons";

export type DockMode = "open" | "minimized" | "closed";

const DESKTOP_QUERY = "(min-width: 1024px)";
const MIN_WIDTH = 360;
const MAX_WIDTH = 920;
const DEFAULT_WIDTH = 520;
const MIN_SIBLING = 300; // always leave room for the list beside the panel
const STORAGE_KEY = "mimiluxx:review-dock-width";
const KEY_STEP = 32;

function subscribeDesktop(cb: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const useIsDesktop = () =>
  useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true
  );

/** The width a reviewer settled on last time. Nothing is rendered while closed, so there's no hydration mismatch. */
function readSavedWidth(): number {
  if (typeof window === "undefined") return DEFAULT_WIDTH;
  try {
    const saved = Number(window.localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(saved) && saved >= MIN_WIDTH && saved <= MAX_WIDTH ? saved : DEFAULT_WIDTH;
  } catch {
    return DEFAULT_WIDTH; // storage can be blocked
  }
}

const ring = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5252A] focus-visible:ring-offset-2";

/**
 * Where the preview panel lives.
 *  - Desktop: a docked pane to the right of its sibling (put both inside a flex row). It is
 *    sticky, resizable by dragging (or ← / → on the handle), and can be minimized to a slim
 *    tab on the right edge.
 *  - Mobile / tablet: a full-screen overlay. "Minimized" doesn't exist there, so it just closes.
 */
export default function ReviewDock({
  mode,
  onModeChange,
  tabLabel,
  tabHint,
  children,
}: {
  mode: DockMode;
  onModeChange: (mode: DockMode) => void;
  /** Text on the minimized tab, e.g. the submitter's name. */
  tabLabel: string;
  /** Small second line on the minimized tab, e.g. "2 of 8". */
  tabHint?: string;
  /** `overlay` is true on small screens, where the panel should hide its minimize button. */
  children: (ctx: { overlay: boolean }) => ReactNode;
}) {
  const desktop = useIsDesktop();
  const aside = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(readSavedWidth);
  const [resizing, setResizing] = useState(false);
  const dragStart = useRef<{ x: number; w: number } | null>(null);

  function clamp(w: number): number {
    const room = (aside.current?.parentElement?.clientWidth ?? Infinity) - MIN_SIBLING - 24;
    return Math.round(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, room, w)));
  }
  function persist(w: number) {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(w));
    } catch {
      /* ignore */
    }
  }

  function onResizeDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStart.current = { x: e.clientX, w: width };
    setResizing(true);
  }
  function onResizeMove(e: ReactPointerEvent<HTMLDivElement>) {
    const s = dragStart.current;
    if (s) setWidth(clamp(s.w + (s.x - e.clientX)));
  }
  function onResizeEnd() {
    if (!dragStart.current) return;
    dragStart.current = null;
    setResizing(false);
    persist(width);
  }
  function onResizeKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    let next: number | null = null;
    if (e.key === "ArrowLeft") next = width + KEY_STEP;
    else if (e.key === "ArrowRight") next = width - KEY_STEP;
    else if (e.key === "Home") next = DEFAULT_WIDTH;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation(); // arrows on the handle resize; they must not switch submissions
    const w = clamp(next);
    setWidth(w);
    persist(w);
  }

  // Full-screen overlay: Esc closes it and the page behind it doesn't scroll.
  const overlay = mode === "open" && !desktop;
  useEffect(() => {
    if (!overlay) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onModeChange("closed");
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [overlay, onModeChange]);

  // When the pane opens beside a page that's scrolled to the top, bring it fully into view
  // (its sticky position only kicks in after scrolling, which would hide the review buttons).
  const docked = mode === "open" && desktop;
  useEffect(() => {
    if (!docked) return;
    const el = aside.current;
    if (el && el.getBoundingClientRect().top > 16) el.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [docked]);

  if (mode === "closed") return null;

  /* ── minimized: a slim tab on the right edge ── */
  if (mode === "minimized") {
    if (!desktop) return null;
    return (
      <button
        type="button"
        onClick={() => onModeChange("open")}
        aria-label={`Expand preview: ${tabLabel}`}
        title="Expand preview"
        className={`panel-in sticky top-4 flex h-[calc(100dvh-2rem)] w-11 shrink-0 flex-col items-center gap-3 rounded-3xl bg-[#111111] py-4 text-white transition hover:bg-black ${ring}`}
      >
        <Icon name="chevronLeft" className="size-5" />
        <span className="flex min-h-0 flex-1 items-center gap-2 text-[13px] font-extrabold [writing-mode:vertical-rl]">
          <span className="truncate">Preview · {tabLabel}</span>
          {tabHint && <span className="shrink-0 text-xs font-bold text-white/60">{tabHint}</span>}
        </span>
        <Icon name="panel" className="size-5 text-[#E5252A]" />
      </button>
    );
  }

  /* ── small screens: full-screen overlay ── */
  if (!desktop) {
    return (
      <div role="dialog" aria-modal="true" aria-label="Submission preview" className="panel-in fixed inset-0 z-50 flex flex-col bg-white">
        {children({ overlay: true })}
      </div>
    );
  }

  /* ── desktop: docked pane ── */
  return (
    <aside
      ref={aside}
      aria-label="Submission preview"
      style={{ width }}
      className={`panel-in sticky top-4 h-[calc(100dvh-2rem)] shrink-0 scroll-mt-4 overflow-visible rounded-3xl border border-neutral-200 bg-white shadow-[0_12px_40px_rgba(0,0,0,0.10)] ${resizing ? "select-none" : ""}`}
    >
      <div className="h-full overflow-hidden rounded-3xl">{children({ overlay: false })}</div>

      {/* drag to resize; ← / → when focused; double-click to reset */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize preview panel"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={onResizeDown}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeEnd}
        onPointerCancel={onResizeEnd}
        onKeyDown={onResizeKey}
        onDoubleClick={() => {
          const w = clamp(DEFAULT_WIDTH);
          setWidth(w);
          persist(w);
        }}
        className="group absolute inset-y-6 -left-2 z-10 w-4 cursor-col-resize touch-none outline-none"
      >
        <span
          className={`absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded-full transition group-hover:bg-[#E5252A]/60 group-focus-visible:bg-[#E5252A] ${resizing ? "bg-[#E5252A]" : "bg-transparent"}`}
        />
      </div>

      {/* collapse handle on the edge */}
      <button
        type="button"
        onClick={() => onModeChange("minimized")}
        aria-label="Collapse preview to the edge"
        title="Collapse preview"
        className={`absolute -left-3.5 top-1/2 z-20 grid h-12 w-7 -translate-y-1/2 place-items-center rounded-full border border-neutral-200 bg-white text-[#111111] shadow-md transition hover:border-[#111111] ${ring}`}
      >
        <Icon name="chevronRight" className="size-4" />
      </button>
    </aside>
  );
}
