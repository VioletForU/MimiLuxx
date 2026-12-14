"use client";

import { useRef, useState, type FormEvent } from "react";
import { updateOrgProfile } from "@/app/actions/orgProfile";
import { createClient } from "@/lib/supabase/client";
import { uploadOrgImage, validateOrgImage } from "@/lib/orgAssets";
import { ACCENT_PRESETS, DEFAULT_ACCENT, accentVars, isHexColor, normalizeAccent } from "@/lib/orgTheme";
import type { OrgProfile } from "@/lib/types/orgHub";
import { initials } from "@/app/admin/ui";
import { Flash, useRun } from "./useRun";
import { btnAccent, btnGhostDanger, btnOutline, fieldLabel, helpText, inputClass, widget, widgetTitle } from "./ui";

/** A picked file that isn't uploaded yet: shown from a local preview until Save. */
type Pending = { file: File; preview: string } | "removed" | null;

export default function OrgProfileForm({ org }: { org: OrgProfile }) {
  const { busy, notice, setNotice, run } = useRun();
  const [name, setName] = useState(org.name);
  const [description, setDescription] = useState(org.description ?? "");
  const [accent, setAccent] = useState(normalizeAccent(org.accent_color));
  const [hexText, setHexText] = useState(normalizeAccent(org.accent_color));
  const [logo, setLogo] = useState<Pending>(null);
  const [banner, setBanner] = useState<Pending>(null);
  const [saving, setSaving] = useState(false);
  const logoInput = useRef<HTMLInputElement>(null);
  const bannerInput = useRef<HTMLInputElement>(null);

  const logoSrc = logo === "removed" ? null : logo ? logo.preview : org.logo_url;
  const bannerSrc = banner === "removed" ? null : banner ? banner.preview : org.banner_url;

  function pick(kind: "logo" | "banner", file: File | undefined) {
    if (!file) return;
    const problem = validateOrgImage(file);
    if (problem) {
      setNotice({ type: "error", text: problem });
      return;
    }
    setNotice(null);
    const pending = { file, preview: URL.createObjectURL(file) };
    (kind === "logo" ? setLogo : setBanner)(pending);
  }

  function setColor(hex: string) {
    setAccent(hex.toUpperCase());
    setHexText(hex.toUpperCase());
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      // Upload new images first, then save the profile with their addresses.
      const supabase = createClient();
      let logoUrl: string | null = org.logo_url;
      let bannerUrl: string | null = org.banner_url;
      if (logo === "removed") logoUrl = null;
      else if (logo) logoUrl = await uploadOrgImage(supabase, org.id, "logo", logo.file);
      if (banner === "removed") bannerUrl = null;
      else if (banner) bannerUrl = await uploadOrgImage(supabase, org.id, "banner", banner.file);

      const ok = await run(
        "save",
        () =>
          updateOrgProfile(org.id, {
            name,
            description,
            accentColor: accent === DEFAULT_ACCENT && !org.accent_color ? null : accent,
            logoUrl,
            bannerUrl,
          }),
        "Organization profile saved.",
        () => {
          setLogo(null);
          setBanner(null);
        }
      );
      void ok;
    } catch (err) {
      setNotice({ type: "error", text: err instanceof Error ? err.message : "Could not upload the image." });
    } finally {
      setSaving(false);
    }
  }

  const working = saving || busy === "save";

  return (
    <form onSubmit={save} className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-6 lg:col-span-3">
        <section className={widget} data-tour="org-settings-basics">
          <h2 className={widgetTitle}>Basics</h2>
          <div className="mt-4 space-y-4">
            <div>
              <label htmlFor="org-name" className={fieldLabel}>Organization name</label>
              <input id="org-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={`${inputClass} w-full`} />
              <p className={helpText}>The web address of this page stays the same if you rename it.</p>
            </div>
            <div>
              <label htmlFor="org-about" className={fieldLabel}>Description</label>
              <textarea id="org-about" value={description} onChange={(e) => setDescription(e.target.value)} rows={5} maxLength={600} className={`${inputClass} w-full`} placeholder="What is this organization about, and who is it for?" />
              <p className={helpText}>{description.length}/600</p>
            </div>
          </div>
        </section>

        <section className={widget} data-tour="org-settings-images">
          <h2 className={widgetTitle}>Images</h2>
          <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <div>
              <p className={fieldLabel}>Logo</p>
              <div className="flex items-center gap-3">
                <span className="grid size-16 place-items-center overflow-hidden rounded-2xl bg-white ring-1 ring-neutral-200">
                  {logoSrc ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logoSrc} alt="" className="size-full object-cover" />
                  ) : (
                    <span className="text-lg font-black text-neutral-400">{initials(name)}</span>
                  )}
                </span>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => logoInput.current?.click()} className={`${btnOutline} !px-3.5 !py-1.5 !text-[13px]`}>
                    {logoSrc ? "Replace" : "Upload"}
                  </button>
                  {logoSrc && <button type="button" onClick={() => setLogo("removed")} className={btnGhostDanger}>Remove</button>}
                </div>
                <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" tabIndex={-1} aria-label="Choose logo image" onChange={(e) => { pick("logo", e.target.files?.[0]); e.target.value = ""; }} />
              </div>
              <p className={helpText}>Square works best.</p>
            </div>
            <div>
              <p className={fieldLabel}>Banner</p>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => bannerInput.current?.click()} className={`${btnOutline} !px-3.5 !py-1.5 !text-[13px]`}>
                  {bannerSrc ? "Replace" : "Upload"}
                </button>
                {bannerSrc && <button type="button" onClick={() => setBanner("removed")} className={btnGhostDanger}>Remove</button>}
                <input ref={bannerInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" tabIndex={-1} aria-label="Choose banner image" onChange={(e) => { pick("banner", e.target.files?.[0]); e.target.value = ""; }} />
              </div>
              <p className={helpText}>Wide images look best (about 3:1). PNG, JPG, WebP or GIF, up to 5 MB.</p>
            </div>
          </div>
        </section>

        <section className={widget}>
          <h2 className={widgetTitle}>Accent color</h2>
          <p className={helpText}>Used for the banner, tabs and highlights on your organization&apos;s pages.</p>
          <div role="radiogroup" aria-label="Accent color presets" className="mt-4 flex flex-wrap gap-2.5">
            {ACCENT_PRESETS.map((p) => (
              <button
                key={p.hex}
                type="button"
                role="radio"
                aria-checked={accent === p.hex}
                aria-label={p.name}
                title={p.name}
                onClick={() => setColor(p.hex)}
                style={{ background: p.hex }}
                className={`size-9 rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] focus-visible:ring-offset-2 ${accent === p.hex ? "ring-2 ring-[#111111] ring-offset-2" : "hover:scale-110"}`}
              />
            ))}
          </div>
          <div className="mt-4 flex items-center gap-3">
            <label htmlFor="org-hex" className="text-[13px] font-bold">Custom</label>
            <input
              id="org-hex"
              value={hexText}
              onChange={(e) => {
                const v = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`;
                setHexText(v.slice(0, 7));
                if (isHexColor(v)) setAccent(v.toUpperCase());
              }}
              maxLength={7}
              spellCheck={false}
              aria-invalid={!isHexColor(hexText)}
              className={`${inputClass} w-28 font-mono`}
            />
            <input type="color" aria-label="Pick a custom color" value={accent.toLowerCase()} onChange={(e) => setColor(e.target.value)} className="size-10 cursor-pointer rounded-lg border border-neutral-300 bg-white p-1" />
          </div>
        </section>

        <Flash notice={notice} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={working || name.trim().length < 2 || !isHexColor(hexText)} className={btnAccent} style={accentVars(accent) as React.CSSProperties}>
            {working ? "Saving…" : "Save changes"}
          </button>
        </div>

        <section className="rounded-3xl border border-neutral-200 p-6">
          <h2 className={widgetTitle}>Delete organization</h2>
          <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-[#404040]">
            Deleting an organization removes its members, committees and files, so only an Admin can do it, from the Admin panel.
          </p>
        </section>
      </div>

      <aside className="lg:col-span-2" aria-label="Preview">
        <div className="sticky top-6 rounded-3xl border border-neutral-200 p-4" style={accentVars(accent) as React.CSSProperties}>
          <p className="mb-3 text-[13px] font-bold text-[#6b6b6b]">Preview</p>
          <div
            className="h-28 overflow-hidden rounded-2xl"
            style={bannerSrc ? undefined : { background: "linear-gradient(to bottom, #06080A 0 25%, var(--org-accent) 25% 100%)" }}
          >
            {bannerSrc && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={bannerSrc} alt="" className="size-full object-cover" />
            )}
          </div>
          <div className="-mt-8 flex items-end gap-3 px-3">
            <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white ring-4 ring-white shadow-md">
              {logoSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoSrc} alt="" className="size-full object-cover" />
              ) : (
                <span className="grid size-full place-items-center text-lg font-black" style={{ background: "var(--org-accent)", color: "var(--org-accent-ink)" }}>{initials(name)}</span>
              )}
            </span>
            <p className="truncate pb-1 text-lg font-black tracking-tight">{name || "Organization name"}</p>
          </div>
          <div className="mt-4 flex gap-4 border-b border-neutral-200 px-3 text-sm font-bold">
            <span className="py-2 shadow-[inset_0_-3px_0_var(--org-accent)]">Overview</span>
            <span className="py-2 text-neutral-400">Tasks</span>
            <span className="py-2 text-neutral-400">Members</span>
          </div>
          <p className="mt-3 line-clamp-4 px-3 text-sm leading-relaxed text-[#404040]">{description || "Your description appears here."}</p>
        </div>
      </aside>
    </form>
  );
}
