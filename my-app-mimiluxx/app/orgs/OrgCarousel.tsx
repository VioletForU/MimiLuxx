"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import styles from "./OrgCarousel.module.css";
import { LOADING_TIMEOUT_MS } from "@/components/loading/loadingConfig";

export type OrgCard = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  banner_url?: string | null;
  logo_url?: string | null;
  accent_color?: string | null;
  role?: string | null;
};
const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

const MIN_SCALE = 0.54;

export default function OrgCarousel({ orgs }: { orgs: OrgCard[] }) {
  const track = useRef<HTMLDivElement>(null);
  const slots = useRef<(HTMLDivElement | null)[]>([]);
  const raf = useRef(0);
  const [active, setActive] = useState(Math.min(1, orgs.length - 1));
  // Mirror of `active` for the resize / keyboard handlers, so they don't have to be re-bound
  // (and the carousel re-centred) every time the centred card changes.
  const activeRef = useRef(Math.min(1, orgs.length - 1));
  // Slug of the organization being opened, so the card can show it's working.
  const [opening, setOpening] = useState<string | null>(null);

  const update = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const centre = el.scrollLeft + el.clientWidth / 2;
    let best = 0;
    let bestDist = Infinity;
    slots.current.forEach((slot, i) => {
      if (!slot) return;
      const d = Math.abs(slot.offsetLeft + slot.offsetWidth / 2 - centre) / slot.offsetWidth;
      const s = 1 - Math.min(d, 1) * (1 - MIN_SCALE);
      slot.style.setProperty("--s", s.toFixed(3));
      slot.style.zIndex = String(Math.round(s * 10));
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    activeRef.current = best;
    setActive(best);
  }, []);

  const goTo = useCallback(
    (i: number, behavior: ScrollBehavior = "smooth") => {
      const el = track.current;
      const slot = slots.current[Math.max(0, Math.min(orgs.length - 1, i))];
      if (!el || !slot) return;
      el.scrollTo({ left: slot.offsetLeft + slot.offsetWidth / 2 - el.clientWidth / 2, behavior });
    },
    [orgs.length]
  );

  useEffect(() => {
    goTo(Math.min(1, orgs.length - 1), "instant");
    update();
    const onResize = () => {
      goTo(activeRef.current, "instant");
      update();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") goTo(activeRef.current + 1);
      if (e.key === "ArrowLeft") goTo(activeRef.current - 1);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
      cancelAnimationFrame(raf.current);
    };
  }, [goTo, update, orgs.length]);

  // If the page is still here after the loading timeout (or the person came back via the
  // browser's back button), stop showing "Opening…".
  useEffect(() => {
    if (!opening) return;
    const id = window.setTimeout(() => setOpening(null), LOADING_TIMEOUT_MS);
    return () => window.clearTimeout(id);
  }, [opening]);

  return (
    <main className="org-carousel relative mt-[clamp(0.5rem,3vh,2.5rem)]">
      <section className="relative" aria-label="Choose an organization" aria-roledescription="carousel" data-tour="org-carousel">
        <button
          type="button"
          aria-label="Previous organization"
          disabled={active === 0}
          onClick={() => goTo(active - 1)}
          className="carousel-arrow absolute left-[clamp(1rem,3vw,3rem)] top-[62%] z-30 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink shadow-[0_6px_20px_rgba(0,0,0,0.25)]"
        >
          ‹
        </button>

        <div
          ref={track}
          className="carousel-track"
          tabIndex={-1}
          onScroll={() => {
            cancelAnimationFrame(raf.current);
            raf.current = requestAnimationFrame(update);
          }}
        >
          {orgs.map((org, i) => (
            <div
              key={org.id}
              ref={(el) => {
                slots.current[i] = el;
              }}
              className="carousel-slot"
              style={{ ["--i" as string]: i }}
            >
              {/* Opens the organization hub (overview, tasks, members, committees, settings). */}
              <Link
                href={`/orgs/${org.slug}`}
                className={styles.card}
                style={{ ["--accent" as string]: org.accent_color || "#ED1C24" }}
                aria-label={org.name}
                aria-busy={opening === org.slug || undefined}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  // Already opening one: ignore extra clicks instead of queuing navigations.
                  if (opening) {
                    e.preventDefault();
                    return;
                  }
                  setOpening(org.slug);
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <span className={styles.banner} aria-hidden="true">
                  {org.banner_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={org.banner_url} alt="" />
                  )}
                  <span className={styles.mark}>{initialsOf(org.name)}</span>
                  {org.role && <span className={styles.role}>{org.role}</span>}
                </span>
                <span className={styles.logo} aria-hidden="true">
                  {org.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={org.logo_url} alt="" />
                  ) : (
                    initialsOf(org.name)
                  )}
                </span>
                <span className={styles.body}>
                  <span className={styles.name}>{org.name}</span>
                  <span className={styles.desc}>{org.description || "Tap to open this organization."}</span>
                  <span className={styles.cta}>
                    Open <span aria-hidden="true">→</span>
                  </span>
                </span>
                {opening === org.slug && (
                  <span
                    role="status"
                    className="absolute inset-0 z-10 flex flex-col rounded-[inherit] items-center justify-center gap-3 bg-black/55 text-white"
                  >
                    <span className="size-[12%] min-h-8 min-w-8 animate-spin rounded-full border-[5px] border-white/30 border-t-white motion-reduce:animate-none" />
                    <span className="text-[calc(var(--card-w)*0.045)] font-bold">Opening…</span>
                  </span>
                )}
              </Link>
            </div>
          ))}
        </div>

        <button
          type="button"
          aria-label="Next organization"
          disabled={active === orgs.length - 1}
          onClick={() => goTo(active + 1)}
          className="carousel-arrow absolute right-[clamp(1rem,3vw,3rem)] top-[62%] z-30 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink shadow-[0_6px_20px_rgba(0,0,0,0.25)]"
        >
          ›
        </button>
      </section>
    </main>
  );
}
