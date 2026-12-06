"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { completeOnboarding } from "@/app/onboarding/actions";

type Step = { target?: string; title: string; body: string };
type Rect = { top: number; left: number; width: number; height: number };

const ALL_STEPS: Step[] = [
  { title: "Welcome to MimiLuxx", body: "Sync your people, drive your mission. Here's a 30-second tour of what you can do." },
  { target: "search", title: "Search everything", body: "Find committees, people, folders and files you have access to." },
  { target: "new-task", title: "Create a task", body: "Add what needs doing and when. Your dashboard ranks tasks by deadline." },
  { target: "nav-orgs", title: "Your organizations", body: "Open an organization to see its members, committees, folders and announcements." },
  { target: "nav-tasks", title: "All your tasks", body: "Track pending, submitted and missed tasks in one place." },
  { target: "nav-approvals", title: "Approvals", body: "See which sign-offs are waiting and who is holding them." },
  { target: "nav-notifications", title: "Notifications", body: "Updates about your folders show up here with an unread badge." },
  { target: "nav-settings", title: "Settings", body: "Update your profile, security and notification preferences." },
  { title: "You're all set!", body: "You're ready to start using MimiLuxx." },
  { title: "You're all set!", body: "You can replay this tour anytime from Settings → Preferences." },
];

const PAD = 8;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const find = (t: string) => document.querySelector<HTMLElement>(`[data-tour="${t}"]`);

export default function OnboardingTour({ userId, done }: { userId: string; done: boolean }) {
/**
 * auto   = this is a new account that hasn't finished onboarding (profiles.onboarded_at is null).
 *          Finishing or skipping saves that to the database, so it never shows again.
 * replay = opened from Settings (/dashboard?tour=1). Doesn't change anything in the database.
 */
export default function OnboardingTour({ auto, replay }: { auto: boolean; replay: boolean }) {
  const router = useRouter();
  const [steps, setSteps] = useState<Step[]>([]);
  const [active, setActive] = useState(false);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [vw, setVw] = useState(0);
  const [vh, setVh] = useState(0);

  const start = useCallback(() => {
    // Only keep steps whose element is actually visible on this screen size.
    const usable = ALL_STEPS.filter((s) => {
      if (!s.target) return true;
      const el = find(s.target);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    setSteps(usable);
    setIndex(0);
    setActive(true);
  }, []);

  const finish = useCallback(() => {
    setActive(false);

    
    // Saved on the account, so the tour stays finished on other devices too.
    createClient()
      .auth.updateUser({ data: { onboarding_done: true } })
      .then(({ error }) => {
        if (error) console.error("Could not save onboarding status:", error.message);
      });
  }, [userId]);
    if (auto) void completeOnboarding();
    if (replay) router.replace("/dashboard"); // drop ?tour=1 so a refresh doesn't replay it
  }, [auto, replay, router]);

  // Start after the page's entrance animation. Also listens for "replay" events.
  useEffect(() => {
    let seen = done;
    try {
      seen = seen || localStorage.getItem(keyFor(userId)) === "done";
    } catch {}
    const timer = seen ? null : window.setTimeout(start, 900);
    const timer = auto || replay ? window.setTimeout(start, 900) : null;
    window.addEventListener("mimiluxx:start-tour", start);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("mimiluxx:start-tour", start);
    };
  }, [userId, done, start]);
  }, [auto, replay, start]);

  const measure = useCallback(() => {
    setVw(window.innerWidth);
    setVh(window.innerHeight);
    const target = steps[index]?.target;
    const el = target ? find(target) : null;
    if (!el) return setRect(null);
    const r = el.getBoundingClientRect();
    setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
  }, [steps, index]);

  // On each step: bring the target into view, then measure it.
  useEffect(() => {
    if (!active) return;
    const target = steps[index]?.target;
    if (target) find(target)?.scrollIntoView({ block: "nearest", inline: "center" });
    const id = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(id);
  }, [active, steps, index, measure]);

  useEffect(() => {
    if (!active) return;
    const next = () => setIndex((i) => Math.min(i + 1, steps.length - 1));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight") (index === steps.length - 1 ? finish : next)();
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
  }, [active, index, steps.length, measure, finish]);

  if (!active || steps.length === 0) return null;

  const step = steps[index];
  const last = index === steps.length - 1;
  const width = Math.min(320, vw - 24);

  // Tooltip position: below the target if there's room, otherwise above. Centered when no target.
  let tipStyle: CSSProperties = { width, left: (vw - width) / 2, top: vh / 2, transform: "translateY(-50%)" };
  let arrow: { left: number; below: boolean } | null = null;
  if (rect) {
    const below = vh - (rect.top + rect.height) > 220;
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
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label="MimiLuxx tutorial">
      {rect ? (
        <div
          className="tour-ring pointer-events-none fixed rounded-2xl transition-all duration-300"
          style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
        />
      ) : (
        <div className="absolute inset-0 bg-black/60" />
      )}

      <div key={index} className="tour-pop fixed rounded-2xl bg-white p-5 shadow-[0_20px_50px_rgba(0,0,0,0.35)]" style={tipStyle}>
        {arrow && (
          <span
            aria-hidden="true"
            className={`absolute size-4 rotate-45 bg-white ${arrow.below ? "-top-2" : "-bottom-2"}`}
            style={{ left: arrow.left }}
          />
        )}
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#E5252A]">
          Step {index + 1} of {steps.length}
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
              {last ? "Get started" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
