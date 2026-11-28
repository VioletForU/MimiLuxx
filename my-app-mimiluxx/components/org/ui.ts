// Shared look for the organization hub. Same palette as the dashboard (white canvas,
// #F6F6F6 cards, near-black pills). The accent colour comes from the organization
// itself through the --org-accent* CSS variables set in the hub layout.

export { inputClass, errorText, linkDanger } from "@/app/admin/ui";

const ring =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--org-accent)] focus-visible:ring-offset-2";

export const widget = "rounded-3xl bg-[#F6F6F6] p-6";
export const widgetTitle = "text-lg font-extrabold tracking-tight text-[#111111]";
export const rowCard = "rounded-2xl bg-white px-4 py-3";
export const fieldLabel = "mb-1.5 block text-[13px] font-bold text-[#111111]";
export const helpText = "mt-1.5 text-[13px] leading-relaxed text-[#6b6b6b]";

const pill =
  "inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-40";
export const btnDark = `${pill} bg-[#111111] text-white hover:bg-black ${ring}`;
export const btnAccent = `${pill} bg-[var(--org-accent)] text-[var(--org-accent-ink)] hover:brightness-90 ${ring}`;
export const btnOutline = `${pill} border border-neutral-300 bg-white text-[#111111] hover:border-[#111111] ${ring}`;
export const btnSmall = "px-3.5 py-1.5 text-[13px]";
export const btnGhostDanger =
  "rounded-full px-3 py-1.5 text-[13px] font-bold text-red-700 transition hover:bg-red-50 disabled:opacity-40 " + ring;

export const selectClass =
  "rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-900 outline-none transition focus:border-neutral-900 focus:ring-2 focus:ring-[var(--org-accent)]/40 disabled:cursor-not-allowed disabled:bg-neutral-100";

/** The Adviser role is the "Teacher Coordinator" in this app; show both names. */
export function orgRoleLabel(role: string): string {
  return role === "Adviser" ? "Adviser / Coordinator" : role;
}

/** Order people by how much of the organization they run. */
export const ROLE_RANK: Record<string, number> = {
  President: 0,
  Adviser: 1,
  "Vice President": 2,
  Secretary: 3,
  "Committee Head": 4,
  Member: 5,
};

/** Role chip: filled for the people who run the organization, outlined for everyone else. */
export function roleChipClass(role: string): string {
  const base = "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold";
  if (role === "President" || role === "Adviser") return `${base} bg-[var(--org-accent)] text-[var(--org-accent-ink)]`;
  if (role === "Vice President" || role === "Secretary" || role === "Committee Head")
    return `${base} bg-[#111111] text-white`;
  return `${base} border border-neutral-300 bg-white text-neutral-700`;
}
