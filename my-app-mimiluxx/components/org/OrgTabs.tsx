"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

type Tab = { href: string; label: string; match: (path: string) => boolean };

/**
 * Sub-navigation for one organization. The active tab is underlined in the org's accent colour.
 *
 * Clicking a tab highlights it straight away and runs a progress bar under it until the
 * new page arrives, so a slow tab never feels like the click was ignored.
 */
export default function OrgTabs({
  slug,
  canManage,
  canViewMatrix = false,
  canSubmitTranscript = false,
}: {
  slug: string;
  canManage: boolean;
  /** Leadership and committee heads. */
  canViewMatrix?: boolean;
  /** President, committee heads and admins. */
  canSubmitTranscript?: boolean;
}) {
  const pathname = usePathname();
  const base = `/orgs/${slug}`;

  // The tab the person just clicked. Cleared as soon as the URL changes (navigation finished).
  const [pending, setPending] = useState<string | null>(null);
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setPending(null);
  }

  const tabs: Tab[] = [
    { href: base, label: "Overview", match: (p) => p === base },
    { href: `${base}/tasks`, label: "Tasks", match: (p) => p.startsWith(`${base}/tasks`) },
    { href: `${base}/members`, label: "Members", match: (p) => p.startsWith(`${base}/members`) },
    { href: `${base}/committees`, label: "Committees", match: (p) => p.startsWith(`${base}/committees`) },
    { href: `${base}/folders`, label: "Folders", match: (p) => p.startsWith(`${base}/folders`) },
  ];
  if (canViewMatrix) tabs.push({ href: `${base}/matrix`, label: "Progress", match: (p) => p.startsWith(`${base}/matrix`) });
  if (canSubmitTranscript) tabs.push({ href: `${base}/transcripts`, label: "Transcripts", match: (p) => p.startsWith(`${base}/transcripts`) });
  if (canManage) tabs.push({ href: `${base}/settings`, label: "Settings", match: (p) => p.startsWith(`${base}/settings`) });

  const current = tabs.find((t) => t.match(pathname))?.href;

  return (
    <nav aria-label="Organization sections" data-tour="org-tabs" className="no-scrollbar -mx-1 mt-6 overflow-x-auto border-b border-neutral-200">
      <ul className="flex min-w-max gap-1 px-1">
        {tabs.map((t) => {
          const isCurrent = t.href === current;
          const isPending = pending === t.href && !isCurrent;
          const highlighted = pending ? isPending : isCurrent;
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                data-tour={`tab-${t.label.toLowerCase()}`}
                aria-current={isCurrent ? "page" : undefined}
                aria-busy={isPending || undefined}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  if (!isCurrent) setPending(t.href);
                }}
                className={`relative block px-4 py-3 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--org-accent)] ${
                  highlighted
                    ? "text-[#111111] shadow-[inset_0_-3px_0_var(--org-accent)]"
                    : "text-neutral-500 hover:text-[#111111]"
                }`}
              >
                {t.label}
                {isPending && (
                  <span
                    aria-hidden="true"
                    className="loader-fill absolute inset-x-0 bottom-0 h-[3px] bg-[var(--org-accent)] opacity-60"
                    style={{ animationDuration: "3000ms" }}
                  />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
