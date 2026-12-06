import Link from "next/link";
import type { OrgProfile } from "@/lib/types/orgHub";
import { initials } from "@/app/admin/ui";
import { btnAccent, btnOutline, orgRoleLabel } from "./ui";

/**
 * Banner, logo, name and the viewer's own role. With no banner uploaded it echoes the
 * organization cards on the Org Page: an ink band over the accent colour.
 */
export default function OrgHeader({
  org,
  role,
  isAdmin,
  memberCount,
  committeeCount,
  canManage,
}: {
  org: OrgProfile;
  role: string | null;
  isAdmin: boolean;
  memberCount: number;
  committeeCount: number;
  canManage: boolean;
}) {
  const base = `/orgs/${org.slug}`;
  const yourRole = role ? orgRoleLabel(role) : isAdmin ? "Admin" : null;

  return (
    <header data-tour="org-header">
      <div
        className="relative h-40 overflow-hidden rounded-[28px] sm:h-56"
        style={
          org.banner_url
            ? undefined
            : { background: "linear-gradient(to bottom, #06080A 0 25%, var(--org-accent) 25% 100%)" }
        }
      >
        {org.banner_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={org.banner_url} alt="" className="size-full object-cover" />
        )}
      </div>

      <div className="relative flex flex-wrap items-end gap-x-5 gap-y-4 px-2 sm:px-6">
        <div className="-mt-12 grid size-24 shrink-0 place-items-center overflow-hidden rounded-[26px] bg-white ring-4 ring-white shadow-[0_8px_24px_rgba(0,0,0,0.15)] sm:-mt-14 sm:size-28">
          {org.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={org.logo_url} alt={`${org.name} logo`} className="size-full object-cover" />
          ) : (
            <span
              className="grid size-full place-items-center text-3xl font-black"
              style={{ background: "var(--org-accent)", color: "var(--org-accent-ink)" }}
              aria-hidden="true"
            >
              {initials(org.name)}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 pt-3">
          <h1 className="truncate text-[28px] font-black leading-tight tracking-tight text-[#111111] sm:text-[34px]">{org.name}</h1>
          <p className="mt-0.5 text-sm text-[#6b6b6b]">
            {memberCount} {memberCount === 1 ? "member" : "members"} · {committeeCount}{" "}
            {committeeCount === 1 ? "committee" : "committees"}
            {yourRole && <span> · You are {/^[AEIOU]/i.test(yourRole) ? "an" : "a"} {yourRole}</span>}
          </p>
        </div>

        {canManage && (
          <div className="flex gap-2 pb-1">
            <Link href={`${base}/settings`} className={`${btnOutline}`}>
              Edit profile
            </Link>
            <Link href={`${base}/members?invite=1`} className={`${btnAccent}`} data-tour="org-invite">
              Invite members
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
