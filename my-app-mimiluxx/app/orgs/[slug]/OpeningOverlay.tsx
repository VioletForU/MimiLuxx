"use client";

import { useLinkStatus } from "next/link";

/** Covers the card while its organization page is loading. Must be rendered inside a <Link>. */
export default function OpeningOverlay() {
  const { pending } = useLinkStatus();
  if (!pending) return null;

  return (
    <span role="status" className="absolute inset-0 z-20 grid place-items-center rounded-3xl bg-white/75 backdrop-blur-sm">
      <span className="size-9 animate-spin rounded-full border-4 border-neutral-200 border-t-brand motion-reduce:animate-none" />
      <span className="sr-only">Opening…</span>
    </span>
  );
}
