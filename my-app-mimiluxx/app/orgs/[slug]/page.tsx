import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { initials } from "@/app/admin/ui";
import type { OrgProfile } from "@/lib/types/orgHub";
import OpeningOverlay from "./OpeningOverlay";

const NAV = [
  { href: "/dashboard", label: "Home" },
  { href: "/orgs", label: "Orgs" },
  { href: "/tasks", label: "Tasks" },
  { href: "/settings", label: "Settings" },
];

export default async function OrgsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <main className="mx-auto max-w-md p-6">
        <p>Not logged in</p>
        <Link href="/login" className="underline">Go to login</Link>
      </main>
    );
  }

  const { data, error } = await supabase
    .from("organizations")
    .select("id, name, slug, description, banner_url, logo_url, accent_color")
    .order("name", { ascending: true });
  const orgs = (data ?? []) as OrgProfile[];

  // This person's role in each organization. Empty until 008_org_members.sql is run.
  const { data: memberships } = await supabase
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id);
  const roles = new Map((memberships ?? []).map((m) => [m.organization_id as string, m.role as string]));

  return (
    <div className="min-h-screen bg-[#F5F6F8] pb-32 text-ink">
      <main className="mx-auto w-full max-w-6xl px-5 sm:px-8">
        <header className="pt-8 sm:pt-12">
          <Link href="/dashboard" className="text-xl font-black tracking-tight">
            Mimi<span className="text-brand">Luxx</span>
          </Link>
          <h1 className="mt-8 text-4xl font-black tracking-tight sm:text-5xl">Community</h1>
          <p className="mt-2 text-base text-neutral-500">Pick an organization to see its members, tasks and committees.</p>
        </header>

        {error ? (
          <p role="alert" className="mt-8 rounded-2xl bg-red-50 p-4 text-sm text-red-700">
            Could not load organizations: {error.message}
          </p>
        ) : orgs.length === 0 ? (
          <div className="mt-10 rounded-3xl border border-dashed border-neutral-300 bg-white px-6 py-16 text-center">
            <p className="font-bold">No organizations yet</p>
            <Link href="/admin/users" className="mt-2 inline-block text-sm text-neutral-500 underline">
              Create one in the admin panel
            </Link>
          </div>
        ) : (
          <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {orgs.map((org) => {
              const role = roles.get(org.id);
              const manages = role === "President" || role === "Adviser";
              const accent = org.accent_color ?? "#ED1C24";

              return (
                <li
                  key={org.id}
                  className="group relative flex flex-col overflow-hidden rounded-3xl border border-black/5 bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-xl motion-reduce:transform-none"
                >
                  <div
                    className="relative h-32"
                    style={{ background: `linear-gradient(135deg, ${accent}, #06080A)` }}
                  >
                    {org.banner_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={org.banner_url} alt="" className="size-full object-cover" />
                    )}
                    {role && (
                      <span className="absolute right-4 top-4 rounded-full bg-white/90 px-3 py-1 text-xs font-bold">
                        {role}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col px-6 pb-6">
                    <div className="relative -mt-8 grid size-16 place-items-center overflow-hidden rounded-2xl bg-white text-xl font-black ring-4 ring-white shadow-md">
                      {org.logo_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={org.logo_url} alt="" className="size-full object-cover" />
                      ) : (
                        <span style={{ color: accent }} aria-hidden="true">{initials(org.name)}</span>
                      )}
                    </div>

                    <h2 className="mt-4 truncate text-xl font-extrabold tracking-tight">
                      {/* The ::after stretches this link over the whole card. */}
                      <Link
                        href={`/orgs/${org.slug}`}
                        className="after:absolute after:inset-0 after:rounded-3xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-brand"
                      >
                        {org.name}
                        <OpeningOverlay />
                      </Link>
                    </h2>
                    <p className="mt-1 line-clamp-2 min-h-10 text-sm text-neutral-500">
                      {org.description || "No description yet."}
                    </p>

                    <div className="mt-5 flex items-center justify-between border-t border-neutral-100 pt-4 text-sm font-bold">
                      <span>
                        Open <span className="inline-block transition group-hover:translate-x-1" aria-hidden="true">→</span>
                      </span>
                      {manages && (
                        <Link
                          href={`/orgs/${org.slug}/members`}
                          className="relative z-10 rounded-full bg-neutral-900 px-4 py-2 text-xs text-white transition hover:bg-black"
                        >
                          Manage members
                        </Link>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>

      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-5 z-40 mx-auto flex w-max items-center gap-1 rounded-full border border-black/5 bg-white/90 p-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.15)] backdrop-blur"
      >
        {NAV.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            aria-current={href === "/orgs" ? "page" : undefined}
            className={`rounded-full px-4 py-2 text-sm font-bold transition ${
              href === "/orgs" ? "bg-neutral-900 text-white" : "text-neutral-600 hover:bg-neutral-100"
            }`}
          >
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
