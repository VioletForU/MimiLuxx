/** The MimiLuxx red, used until an organization picks its own accent. */
export const DEFAULT_ACCENT = "#E5252A";

export const ACCENT_PRESETS: { name: string; hex: string }[] = [
  { name: "MimiLuxx red", hex: "#E5252A" },
  { name: "Tangerine", hex: "#F26B1D" },
  { name: "Marigold", hex: "#F2B705" },
  { name: "Forest", hex: "#2F8F4E" },
  { name: "Teal", hex: "#0E8C8C" },
  { name: "Ocean", hex: "#1F6FEB" },
  { name: "Violet", hex: "#7A4FE0" },
  { name: "Rose", hex: "#D6336C" },
  { name: "Slate", hex: "#3B4252" },
];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: string | null | undefined): value is string {
  return !!value && HEX_RE.test(value);
}

/** A valid #RRGGBB accent, or the default. */
export function normalizeAccent(value: string | null | undefined): string {
  return isHexColor(value) ? value.toUpperCase() : DEFAULT_ACCENT;
}

function rgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white, whichever reads better on top of the accent. */
export function readableInk(accent: string): string {
  return contrast(accent, "#FFFFFF") >= contrast(accent, "#111111") ? "#FFFFFF" : "#111111";
}

/** The accent darkened just enough to be readable as TEXT on white (WCAG AA, 4.5:1). */
export function accentAsText(accent: string): string {
  let [r, g, b] = rgb(accent);
  const hex = (): string => "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
  for (let i = 0; i < 40 && contrast(hex(), "#FFFFFF") < 4.5; i++) {
    r = Math.round(r * 0.92);
    g = Math.round(g * 0.92);
    b = Math.round(b * 0.92);
  }
  return hex().toUpperCase();
}

/** The accent as a see-through tint, for soft backgrounds. */
export function accentSoft(accent: string, alpha = 0.12): string {
  const [r, g, b] = rgb(accent);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** CSS variables every piece of the org page reads. Set once on the page wrapper. */
export function accentVars(value: string | null | undefined): Record<string, string> {
  const accent = normalizeAccent(value);
  return {
    "--org-accent": accent,
    "--org-accent-ink": readableInk(accent),
    "--org-accent-text": accentAsText(accent),
    "--org-accent-soft": accentSoft(accent),
  };
}
