import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import OrgCarousel, { type OrgCard } from "./OrgCarousel";
import { isPanelAdmin } from "@/lib/types/roles";
import FeatureTour from "@/components/onboarding/FeatureTour";
import TourButton from "@/components/onboarding/TourButton";
import { ORGS_TOUR, getSeenTours } from "@/lib/tours";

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

  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const isAdmin = isPanelAdmin(me?.role);

  const seenTours = await getSeenTours(supabase, user.id);

  const { data, error } = await supabase
    .from("organizations")
    .select("id, name, slug, description, banner_url, logo_url, accent_color")
    .order("name", { ascending: true });

  // Organizations this person runs: president or adviser (coordinator). Empty until 008_org_members.sql is run.
  const { data: managerOf } = await supabase
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id);
  const roles = new Map((managerOf ?? []).map((m) => [m.organization_id as string, m.role as string]));
  const managedIds = new Set([...roles].filter(([, r]) => r === "President" || r === "Adviser").map(([id]) => id));
  const managed = (data ?? []).filter((o) => managedIds.has(o.id));

  return (
    <div className="relative min-h-screen overflow-hidden bg-white text-ink">
      <header className="flex select-none flex-col items-center pt-[clamp(1.5rem,5vh,3.5rem)] text-center">
        <h1 className="text-[clamp(28px,2.6vw,42px)] font-black leading-none tracking-tight">
          Mimi<span className="text-brand">Luxx</span>
        </h1>
        <p className="mt-1 text-[clamp(14px,1.2vw,20px)] font-semibold">Community</p>
      </header>

      {error && <p className="mt-6 text-center text-sm text-red-700">Could not load organizations: {error.message}</p>}

      {!error && (data ?? []).length === 0 ? (
        <div className="mx-auto mt-24 max-w-md px-4 text-center text-neutral-500">
          <p className="font-bold text-neutral-800">You&apos;re not in an organization yet.</p>
          {isAdmin ? (
            <>
              <p className="mt-2 text-sm">No organizations exist yet. Create the first one and assign its president.</p>
              <Link href="/admin" className="mt-3 inline-block text-sm font-semibold underline">Create one in the admin panel</Link>
            </>
          ) : (
            <p className="mt-2 text-sm">
              Ask your organization&apos;s president or adviser for an invite link, then open it while you&apos;re signed in.
              Pending email invites are picked up automatically when you open your dashboard.
            </p>
          )}
        </div>
      ) : (
        <>
          <OrgCarousel orgs={(data ?? []).map((o) => ({ ...o, role: roles.get(o.id) ?? null })) as OrgCard[]} />
          <OrgCarousel orgs={(data ?? []) as OrgCard[]} />
          <div className="mt-4 flex justify-center">
            <TourButton id="orgs">Take a tour</TourButton>
          </div>
          <FeatureTour tours={[ORGS_TOUR]} autoId={seenTours && !seenTours.has("orgs") ? "orgs" : null} />
        </>
      )}

      {managed.length > 0 && (
        <div className="mx-auto mt-6 flex max-w-xl flex-wrap items-center justify-center gap-2 px-4 text-sm">
          <span className="font-semibold text-neutral-500">You manage:</span>
          {managed.map((o) => (
            <Link
              key={o.id}
              href={`/orgs/${o.slug}/members`}
              className="rounded-full bg-neutral-900 px-3.5 py-1.5 font-semibold text-white transition hover:bg-black"
            >
              {o.name}
            </Link>
          ))}
        </div>
      )}

      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-[clamp(1rem,4vh,2.5rem)] z-40 mx-auto flex w-max items-center gap-6 rounded-md bg-white px-4 py-3 shadow-[0_10px_30px_rgba(0,0,0,0.3)]"
      >
        <Link href="/dashboard" aria-label="Home" className="text-sm font-extrabold text-brand transition hover:scale-110">Home</Link>
        <span aria-current="page" className="text-sm font-extrabold">Organizations</span>
        <Link href="/tasks" className="text-sm font-extrabold transition hover:scale-110">My Tasks</Link>
        <Link href="/announcements" className="text-sm font-extrabold transition hover:scale-110">Announcements</Link>
        <Link href="/notifications" className="text-sm font-extrabold transition hover:scale-110">Notifications</Link>
        <Link href="/settings" className="text-sm font-extrabold transition hover:scale-110">Settings</Link>
      </nav>
    </div>
  );
}
