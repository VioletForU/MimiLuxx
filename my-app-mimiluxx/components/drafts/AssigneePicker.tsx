"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

export type PickerMember = { id: string; name: string; committeeIds: string[] };
export type PickerCommittee = { id: string; name: string };

type Props = {
  members: PickerMember[];
  committees: PickerCommittee[];
  /** User ids, in the order they were picked. The first one is the primary assignee. */
  selected: string[];
  /** Saves the new list. Throw to keep the panel open and show the message. */
  onSave: (ids: string[]) => Promise<void>;
  disabled?: boolean;
};

const ui = {
  trigger: {
    background: "#fff",
    color: "#111",
    border: "1px dashed #9ca3af",
    borderRadius: 999,
    padding: "4px 12px",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer",
  } as const,
  panel: {
    position: "absolute",
    zIndex: 30,
    top: "calc(100% + 6px)",
    left: 0,
    width: "min(380px, calc(100vw - 48px))",
    background: "#fff",
    border: "1px solid #d4d4d4",
    borderRadius: 16,
    boxShadow: "0 12px 32px rgba(0,0,0,0.16)",
    padding: 12,
  } as const,
  search: {
    width: "100%",
    border: "1px solid #d4d4d4",
    borderRadius: 10,
    padding: "8px 10px",
    font: "inherit",
    fontSize: 14,
  } as const,
  heading: {
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: 0.4,
    color: "#6b7280",
    margin: "12px 0 4px",
    textTransform: "uppercase",
  } as const,
  row: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    width: "100%",
    padding: "7px 8px",
    border: 0,
    borderRadius: 10,
    background: "transparent",
    font: "inherit",
    fontSize: 14,
    textAlign: "left",
    cursor: "pointer",
  } as const,
  small: { fontSize: 12, color: "#6b7280" } as const,
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function Check({ state }: { state: "all" | "some" | "none" }) {
  return (
    <span
      aria-hidden
      style={{
        width: 18,
        height: 18,
        flexShrink: 0,
        borderRadius: 5,
        border: `2px solid ${state === "none" ? "#9ca3af" : "#111"}`,
        background: state === "none" ? "#fff" : "#111",
        color: "#fff",
        display: "grid",
        placeItems: "center",
        fontSize: 12,
        lineHeight: 1,
        fontWeight: 800,
      }}
    >
      {state === "all" ? "✓" : state === "some" ? "–" : ""}
    </span>
  );
}

export default function AssigneePicker({ members, committees, selected, onSave, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>(selected);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const saveLock = useRef(false);
  const panelId = useId();

  const committeeName = useMemo(() => new Map(committees.map((c) => [c.id, c.name])), [committees]);
  const membersOf = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const m of members) for (const c of m.committeeIds) map.set(c, [...(map.get(c) ?? []), m.id]);
    return map;
  }, [members]);

  function show() {
    setDraft(selected);
    setQuery("");
    setError(null);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saveLock.current) {
        e.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!saveLock.current && root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const q = query.trim().toLowerCase();
  const shownCommittees = committees.filter(
    (c) => (membersOf.get(c.id)?.length ?? 0) > 0 && (!q || c.name.toLowerCase().includes(q))
  );
  const shownMembers = members.filter((m) => {
    if (!q) return true;
    if (m.name.toLowerCase().includes(q)) return true;
    return m.committeeIds.some((c) => (committeeName.get(c) ?? "").toLowerCase().includes(q));
  });

  const chosen = new Set(draft);
  const toggleMember = (id: string) =>
    setDraft((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]));

  function committeeState(id: string): "all" | "some" | "none" {
    const ids = membersOf.get(id) ?? [];
    const n = ids.filter((x) => chosen.has(x)).length;
    return n === 0 ? "none" : n === ids.length ? "all" : "some";
  }

  function toggleCommittee(id: string) {
    const ids = membersOf.get(id) ?? [];
    setDraft((d) =>
      committeeState(id) === "all"
        ? d.filter((x) => !ids.includes(x))
        : [...d, ...ids.filter((x) => !d.includes(x))]
    );
  }

  const unchanged = draft.length === selected.length && draft.every((id, i) => id === selected[i]);

  async function save() {
    if (saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
      setOpen(false);
      trigger.current?.focus();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the assignees.");
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  return (
    <div ref={root} style={{ position: "relative", display: "inline-block" }}>
      <button
        ref={trigger}
        type="button"
        style={{ ...ui.trigger, opacity: disabled ? 0.5 : 1 }}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? close() : show())}
      >
        {selected.length === 0 ? "+ Assign members or committees" : "+ Add or change"}
      </button>

      {open && (
        <div id={panelId} role="dialog" aria-label="Choose who this task is assigned to" style={ui.panel}>
          <input
            ref={search}
            type="search"
            style={ui.search}
            placeholder="Search members or committees…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search members or committees"
          />

          <div style={{ maxHeight: 260, overflowY: "auto", marginTop: 4 }}>
            {shownCommittees.length > 0 && (
              <>
                <p style={ui.heading}>Committees · adds everyone in them</p>
                {shownCommittees.map((c) => {
                  const state = committeeState(c.id);
                  const n = membersOf.get(c.id)?.length ?? 0;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="checkbox"
                      aria-checked={state === "all" ? true : state === "some" ? "mixed" : false}
                      style={{ ...ui.row, background: state === "none" ? "transparent" : "#f5f5f5" }}
                      onClick={() => toggleCommittee(c.id)}
                    >
                      <Check state={state} />
                      <span style={{ flex: 1, fontWeight: 700 }}>{c.name}</span>
                      <span style={ui.small}>
                        {n} {n === 1 ? "member" : "members"}
                      </span>
                    </button>
                  );
                })}
              </>
            )}

            <p style={ui.heading}>Members</p>
            {shownMembers.length === 0 && <p style={{ ...ui.small, padding: "6px 8px" }}>No one matches “{query}”.</p>}
            {shownMembers.map((m) => (
              <button
                key={m.id}
                type="button"
                role="checkbox"
                aria-checked={chosen.has(m.id)}
                style={{ ...ui.row, background: chosen.has(m.id) ? "#f5f5f5" : "transparent" }}
                onClick={() => toggleMember(m.id)}
              >
                <Check state={chosen.has(m.id) ? "all" : "none"} />
                <span
                  aria-hidden
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: "50%",
                    background: "#e5e7eb",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 10,
                    fontWeight: 800,
                    flexShrink: 0,
                  }}
                >
                  {initials(m.name)}
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {m.name}
                  </span>
                  {m.committeeIds.length > 0 && (
                    <span style={{ ...ui.small, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {m.committeeIds.map((c) => committeeName.get(c)).filter(Boolean).join(", ")}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>

          {error && (
            <p role="alert" style={{ color: "#b91c1c", fontSize: 13, margin: "8px 0 0" }}>
              {error}
            </p>
          )}

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              marginTop: 10,
              paddingTop: 10,
              borderTop: "1px solid #eee",
            }}
          >
            <span style={{ ...ui.small, flex: 1 }}>
              {draft.length === 0 ? "No one selected" : `${draft.length} selected`}
              {draft.length > 0 && (
                <>
                  {" · "}
                  <button
                    type="button"
                    onClick={() => setDraft([])}
                    disabled={saving}
                    style={{ background: "none", border: 0, padding: 0, font: "inherit", textDecoration: "underline", cursor: "pointer", color: "inherit" }}
                  >
                    Clear
                  </button>
                </>
              )}
            </span>
            <button
              type="button"
              onClick={close}
              disabled={saving}
              style={{ background: "#fff", border: "1px solid #d4d4d4", borderRadius: 999, padding: "6px 14px", fontWeight: 700, fontSize: 13, cursor: "pointer" }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || unchanged}
              style={{
                background: "#111",
                color: "#fff",
                border: 0,
                borderRadius: 999,
                padding: "6px 16px",
                fontWeight: 700,
                fontSize: 13,
                cursor: saving || unchanged ? "default" : "pointer",
                opacity: saving || unchanged ? 0.5 : 1,
              }}
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
