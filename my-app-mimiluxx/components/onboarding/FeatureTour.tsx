"use client";

import { Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { markTourSeen } from "@/app/onboarding/actions";
import type { TourDef, TourStep } from "@/lib/tours";

type Rect = { top: number; left: number; width: number; height: number };

export const START_TOUR_EVENT = "mimiluxx:start-feature-tour";

const PAD = 8;
const FIND_ATTEMPTS = 30; // x 100ms: how long to wait for the next page to draw its target
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const trim = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

function visible(target: string): HTMLElement | null {
  const el = document.querySelector<HTMLElement>(`[data-tour="${target}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}

type Props = {
  /** Every tour that can run on this screen. */
  tours: TourDef[];
  /** Starts by itself (once) when set. Null/undefined: only runs from a button or ?tour=<id>. */
  autoId?: string | null;
  /** Prefix for steps that have a `path`, e.g. "/orgs/my-club". */
  basePath?: string;
};

/**
 * A guided tour that highlights real parts of the screen. Unlike the dashboard tour it can
 * move between pages: a step with `path` sends the person there first and waits for its
 * target to appear. Mount it in a layout and it keeps its place while pages change.
 *
 * A step whose target is not on screen (hidden on a small screen, or nothing to show yet)
 * is shown as a centered card instead of being skipped, so the explanation is never lost.
 */
export default function FeatureTour(props: Props) {
  // useSearchParams needs a Suspense boundary above it.
  return (
    <Suspense fallback={null}>
      <Tour {...props} />
    </Suspense>
  );
}

function Tour({ tours, autoId, basePath = "" }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const [tour, setTour] = useState<TourDef | null>(null);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  // Which step has been positioned. Comparing against the current step means a new step is
  // "not ready" automatically, with no state reset needed inside the effect.
  const [readyKey, setReadyKey] = useState("");
  const [vw, setVw] = useState(0);
  const [vh, setVh] = useState(0);
  const autoStarted = useRef(false);

  const steps: TourStep[] = tour?.steps ?? [];
  const stepKey = tour ? `${tour.id}:${index}` : "";
  const ready = readyKey === stepKey;
  const step: TourStep | undefined = steps[index];
  const wantedPath = step?.path === undefined ? null : trim(`${basePath}${step.path}`);
  const onWantedPath = wantedPath === null || trim(pathname) === wantedPath;

  const open = useCallback(
    (id: string) => {
      const found = tours.find((t) => t.id === id);
      if (!found) return;
      setTour(found);
      setIndex(0);
      setRect(null);
      setReadyKey("");
    },
    [tours]
  );

  const finish = useCallback(() => {
    const id = tour?.id;
    setTour(null);
    setRect(null);
    if (id) void markTourSeen(id);
    if (params.get("tour")) router.replace(pathname); // so a refresh doesn't replay it
  }, [tour, params, pathname, router]);

  // Start: by itself (first time), from ?tour=<id>, or from a button.
  useEffect(() => {
    const wanted = params.get("tour");
    const id = wanted && tours.some((t) => t.id === wanted) ? wanted : !autoStarted.current ? autoId : null;
    if (!id) return;
    const timer = window.setTimeout(() => {
      autoStarted.current = true; // set here so a re-render before it fires can't cancel the start for good
      open(id);
    }, 900); // after the page's entrance animation
    return () => clearTimeout(timer);
  }, [params, tours, autoId, open]);

  useEffect(() => {
    const onStart = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id;
      if (id) open(id);
    };
    window.addEventListener(START_TOUR_EVENT, onStart);
    return () => window.removeEventListener(START_TOUR_EVENT, onStart);
  }, [open]);

  // Move to the page this step lives on.
  useEffect(() => {
    if (tour && !onWantedPath && wantedPath) router.push(wantedPath, { scroll: false });
  }, [tour, onWantedPath, wantedPath, router]);

  const measure = useCallback(() => {
    setVw(window.innerWidth);
    setVh(window.innerHeight);
    const target = step?.target;
    const el = target ? visible(target) : null;
    if (!el) return setRect(null);
    const r = el.getBoundingClientRect();
    setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
  }, [step]);

  // On each step: wait for the page and the target, scroll it into view, then measure.
  useEffect(() => {
    if (!tour || !onWantedPath) return;
    let tries = 0;
    let timer: number | undefined;

    const settle = () => {
      const el = step?.target ? visible(step.target) : null;
      if (el) el.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
      // Let the smooth scroll finish before measuring.
      timer = window.setTimeout(() => {
        measure();
        setReadyKey(stepKey);
      }, el ? 350 : 0);
    };
    const poll = () => {
      if (!step?.target || visible(step.target) || tries++ >= FIND_ATTEMPTS) return settle();
      timer = window.setTimeout(poll, 100);
    };
    poll();
    return () => clearTimeout(timer);
  }, [tour, index, onWantedPath, step, stepKey, measure]);

  useEffect(() => {
    if (!tour) return;
    const last = index === steps.length - 1;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight") (last ? finish : () => setIndex((i) => i + 1))();
      if (e.key === "ArrowLeft") setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [tour, index, steps.length, measure, finish]);

  if (!tour || !step) return null;

  const last = index === steps.length - 1;
  const width = Math.min(340, vw - 24);

  // Below the target if there's room, otherwise above. Centered when nothing is highlighted.
  let tipStyle: CSSProperties = { width, left: (vw - width) / 2, top: vh / 2, transform: "translateY(-50%)" };
  let arrow: { left: number; below: boolean } | null = null;
  if (rect) {
    const below = vh - (rect.top + rect.height) > 240;
    const left = clamp(rect.left + rect.width / 2 - width / 2, 12, vw - width - 12);
    tipStyle = {
      width,
      left,
      top: below ? rect.top + rect.height + 14 : rect.top - 14,
      transform: below ? undefined : "translateY(-100%)",
    };
    arrow = { left: clamp(rect.left + rect.width / 2 - left - 8, 16, width - 32), below };
  }

  return (
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label={`${tour.label} tour`}>
      {rect && ready ? (
        <div
          className="tour-ring pointer-events-none fixed rounded-2xl transition-all duration-300"
          style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
        />
      ) : (
        <div className="absolute inset-0 bg-black/60" />
      )}

      {ready && (
        <div key={index} className="tour-pop fixed rounded-2xl bg-white p-5 shadow-[0_20px_50px_rgba(0,0,0,0.35)]" style={tipStyle}>
          {arrow && (
            <span
              aria-hidden="true"
              className={`absolute size-4 rotate-45 bg-white ${arrow.below ? "-top-2" : "-bottom-2"}`}
              style={{ left: arrow.left }}
            />
          )}
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#E5252A]">
            {tour.label} · {index + 1} of {steps.length}
          </p>
          <h2 className="mt-1 text-lg font-black tracking-tight text-[#111111]">{step.title}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[#555555]">{step.body}</p>

          <div className="mt-4 flex items-center gap-1.5" aria-hidden="true">
            {steps.map((_, i) => (
              <span key={i} className={`h-1.5 rounded-full transition-all ${i === index ? "w-5 bg-[#E5252A]" : "w-1.5 bg-neutral-300"}`} />
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between gap-2">
            {last ? (
              <span />
            ) : (
              <button type="button" onClick={finish} className="min-h-11 rounded-full px-3 text-sm font-bold text-neutral-500 hover:text-[#111111]">
                Skip
              </button>
            )}
            <div className="flex gap-2">
              {index > 0 && (
                <button
                  type="button"
                  onClick={() => setIndex(index - 1)}
                  className="min-h-11 rounded-full border border-neutral-300 px-4 text-sm font-bold hover:border-[#111111]"
                >
                  Back
                </button>
              )}
              <button
                type="button"
                autoFocus
                onClick={last ? finish : () => setIndex(index + 1)}
                className="min-h-11 rounded-full bg-[#E5252A] px-5 text-sm font-extrabold text-white hover:brightness-90"
              >
                {last ? "Done" : "Next"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
