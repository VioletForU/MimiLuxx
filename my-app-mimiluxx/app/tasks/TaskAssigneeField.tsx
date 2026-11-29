"use client";

import { useId } from "react";

export type AssigneeOption = { userId: string; name: string };

/**
 * "Assign to": hand an organization task to one of its members, who gets an email.
 * Renders nothing for personal tasks (they can't be assigned).
 */
export default function TaskAssigneeField({
  options,
  value,
  onChange,
  disabled = false,
}: {
  /** Members of the selected organization; empty/undefined for a personal task. */
  options: AssigneeOption[] | undefined;
  /** "" = nobody, otherwise a user id. */
  value: string;
  onChange: (userId: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  if (!options || options.length === 0) return null;

  return (
    <div>
      <label htmlFor={id} className="label">
        Assign to
      </label>
      <select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        <option value="">Nobody yet</option>
        {options.map((m) => (
          <option key={m.userId} value={m.userId}>
            {m.name}
          </option>
        ))}
      </select>
      <p className="mt-1 text-xs text-ink/60">They&apos;ll get an email (if they have task emails on).</p>
    </div>
  );
}
