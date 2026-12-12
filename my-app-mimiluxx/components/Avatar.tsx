import { initials } from "@/app/admin/ui";

export type Person = { name: string; avatarUrl?: string | null };

const SIZES = {
  sm: "size-6 text-[9px]",
  md: "size-8 text-[11px]",
  lg: "size-10 text-sm",
} as const;

/** A member's profile picture (from Settings), or their initials when they haven't uploaded one. */
export function Avatar({
  person,
  size = "md",
  ring = "ring-white",
}: {
  person: Person;
  size?: keyof typeof SIZES;
  /** Colour of the outline, so overlapping pictures stay readable on any background. */
  ring?: string;
}) {
  const box = `${SIZES[size]} inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ring-2 ${ring}`;
  return person.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={person.avatarUrl} alt="" className={`${box} bg-neutral-200 object-cover`} loading="lazy" />
  ) : (
    <span aria-hidden="true" className={`${box} bg-[#E5252A] font-bold text-white`}>
      {initials(person.name)}
    </span>
  );
}

/**
 * Overlapping pictures, people with a photo first. "+N" shows how many more there are.
 * `label` is read out by screen readers; the pictures themselves are decoration.
 */
export function AvatarStack({
  people,
  max = 3,
  size = "md",
  ring = "ring-white",
  label,
}: {
  people: Person[];
  max?: number;
  size?: keyof typeof SIZES;
  ring?: string;
  label?: string;
}) {
  if (people.length === 0) return null;
  const sorted = [...people].sort((a, b) => Number(!!b.avatarUrl) - Number(!!a.avatarUrl));
  const shown = sorted.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="inline-flex shrink-0 items-center -space-x-2" role={label ? "img" : undefined} aria-label={label}>
      {shown.map((p, i) => (
        <Avatar key={`${p.name}-${i}`} person={p} size={size} ring={ring} />
      ))}
      {extra > 0 && (
        <span
          aria-hidden="true"
          className={`${SIZES[size]} inline-flex shrink-0 items-center justify-center rounded-full bg-neutral-700 font-bold text-white ring-2 ${ring}`}
        >
          +{extra}
        </span>
      )}
    </span>
  );
}
