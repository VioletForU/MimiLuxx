"use client";

import { useId } from "react";
import { Avatar } from "@/components/Avatar";

export type AssigneeOption = { user_id: string; name: string; avatarUrl?: string | null };

/**
 * "Assigned to": tick one or more members of the chosen organization (or nobody).
 * Renders nothing when there is no list of people (personal tasks, or no organization picked).
 */
export default function AssigneeField({
  options,
  value,
  onChange,
  disabled = false,
}: {
  /** The members of the organization currently chosen. */
  options: AssigneeOption[];
  /** The user ids that are ticked. */
  value: string[];
  onChange: (userIds: string[]) => void;
  disabled?: boolean;
}) {
  const legendId = useId();
  if (options.length === 0) return null;

  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  return (
    <fieldset aria-labelledby={legendId}>
      <div className="flex items-baseline justify-between gap-3">
        <legend id={legendId} className="label">
          Assigned to {value.length > 0 && <span className="font-normal normal-case text-[#6b6b6b]">({value.length})</span>}
        </legend>
        {value.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            disabled={disabled}
            className="text-xs font-bold text-[#6b6b6b] hover:text-[#111]"
          >
            Clear
          </button>
        )}
      </div>
      <div className="grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
        {options.map((o) => (
          <label
            key={o.user_id}
            className="flex cursor-pointer items-center gap-3 rounded-xl border border-ink/20 px-3 py-2.5 text-sm font-semibold transition hover:border-ink has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-white has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink"
          >
            <input
              type="checkbox"
              checked={value.includes(o.user_id)}
              onChange={() => toggle(o.user_id)}
              disabled={disabled}
              className="sr-only"
            />
            <Avatar person={{ name: o.name, avatarUrl: o.avatarUrl }} size="sm" ring="ring-transparent" />
            <span className="truncate">{o.name}</span>
          </label>
        ))}
      </div>
      {value.length === 0 && <p className="mt-2 text-xs text-[#6b6b6b]">Nobody yet. You can tick as many people as needed.</p>}
    </fieldset>
  );
}
