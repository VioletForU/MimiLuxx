"use client";

import { START_TOUR_EVENT } from "./FeatureTour";

/** Re-opens a tour mounted on the same screen. */
export default function TourButton({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent(START_TOUR_EVENT, { detail: { id } }))}
      className={
        className ??
        "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 text-xs font-bold text-neutral-700 transition hover:border-[#111111] hover:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5252A]/60"
      }
    >
      <span aria-hidden="true" className="grid size-4 place-items-center rounded-full bg-[#E5252A] text-[10px] font-black text-white">?</span>
      {children}
    </button>
  );
}
