"use client";

import { useId, useState } from "react";

export type ScopeOrg = { id: string; name: string; slug?: string };

/**
 * "Who is this task for?": just the person ("" = personal) or one of their organizations.
 * Personal tasks are private. Organization tasks are visible to every member of it.
 * Renders nothing when the person isn't in any organization (every task is personal then).
 */
export default function TaskScopeField({
  organizations,
  value,
  onChange,
  disabled = false,
  /** Shown instead of the controls when the person may see but not re-file this task. */
  lockedLabel,
}: {
  organizations: ScopeOrg[];
  /** "" for a personal task, otherwise an organization id. */
  value: string;
  onChange: (organizationId: string) => void;
  disabled?: boolean;
  lockedLabel?: string | null;
}) {
  const selectId = useId();
  // Remembers the last organization picked, so flipping to "Just me" and back doesn't lose it.
  const [remembered, setRemembered] = useState(value || (organizations[0]?.id ?? ""));

  if (lockedLabel) {
    return (
      <div>
        <p className="label">Who is this for?</p>
        <p className="rounded-xl bg-[#F5F5F7] px-4 py-3 text-sm text-[#333]">
          Shared with everyone in <strong>{lockedLabel}</strong>. Only the person who created it can change who it&apos;s for.
        </p>
      </div>
    );
  }

  if (organizations.length === 0) return null;

  const isOrg = value !== "";
  const card =
    "flex cursor-pointer flex-col gap-0.5 rounded-xl border border-ink/20 px-4 py-3 text-left transition hover:border-ink has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-white has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink";

  return (
    <fieldset>
      <legend className="label">Who is this for?</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={card}>
          <input
            type="radio"
            name="task-scope"
            checked={!isOrg}
            onChange={() => onChange("")}
            disabled={disabled}
            className="sr-only"
          />
          <span className="text-[13px] font-bold">Just me</span>
          <span className="text-xs opacity-70">Personal. Only you can see it.</span>
        </label>
        <label className={card}>
          <input
            type="radio"
            name="task-scope"
            checked={isOrg}
            onChange={() => onChange(remembered)}
            disabled={disabled}
            className="sr-only"
          />
          <span className="text-[13px] font-bold">An organization</span>
          <span className="text-xs opacity-70">Everyone in it can see it.</span>
        </label>
      </div>

      {isOrg && (
        <div className="mt-3">
          <label htmlFor={selectId} className="sr-only">
            Organization
          </label>
          <select
            id={selectId}
            className="field"
            value={value}
            onChange={(e) => {
              setRemembered(e.target.value);
              onChange(e.target.value);
            }}
            disabled={disabled}
          >
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </fieldset>
  );
}
