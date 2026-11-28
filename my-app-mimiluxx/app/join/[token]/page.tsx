import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/supabase/requireUser";
import { orgRoleLabel } from "@/components/org/ui";
import JoinForm from "./JoinForm";

type Params = { params: Promise<{ token: string }> };

export const metadata = { title: "Join an organization · MimiLuxx" };

type Peek = {
  org_name: string;
  org_slug: string;
  role: string;
  committee_name: string | null;
  valid: boolean;
  already_member: boolean;
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center bg-[#E8EAEF] px-4 py-10">
      <main className="w-full max-w-md rounded-[32px] bg-white p-8 shadow-[0_25px_60px_rgba(0,0,0,0.12)]">
        <p className="text-[28px] font-black leading-none tracking-tight">
          Mimi<span className="text-[#E5252A]">Luxx</span>
        </p>
        {children}
      </main>
    </div>
  );
}

/** Where an invite link lands. Not public: the proxy sends signed-out visitors to /login and back here. */
export default async function JoinPage({ params }: Params) {
  const { token } = await params;
  await requireUser(`/join/${token}`);

  let info: Peek | null = null;
  if (/^[A-Za-z0-9]{16,128}$/.test(token)) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("peek_invite_link", { p_token: token });
    info = ((data ?? []) as Peek[])[0] ?? null;
  }

  if (!info || !info.valid) {
    return (
      <Shell>
        <h1 className="mt-6 text-2xl font-black tracking-tight">This invite link isn&apos;t working</h1>
        <p className="mt-2 text-sm leading-relaxed text-[#6b6b6b]">
          It may have expired, reached its limit or been cancelled. Ask whoever sent it for a new one.
        </p>
        <Link href="/dashboard" className="mt-6 inline-block text-sm font-bold underline underline-offset-4">Go to dashboard</Link>
      </Shell>
    );
  }

  if (info.already_member) {
    return (
      <Shell>
        <h1 className="mt-6 text-2xl font-black tracking-tight">You&apos;re already in {info.org_name}</h1>
        <Link href={`/orgs/${info.org_slug}`} className="mt-6 inline-block rounded-full bg-[#111111] px-6 py-3 text-sm font-bold text-white hover:bg-black">
          Open organization
        </Link>
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="mt-6 text-2xl font-black tracking-tight">Join {info.org_name}</h1>
      <p className="mt-2 text-sm leading-relaxed text-[#6b6b6b]">
        You&apos;ll join as {/^[AEIOU]/i.test(info.role) ? "an" : "a"} <strong className="text-[#111111]">{orgRoleLabel(info.role)}</strong>
        {info.committee_name ? <> in the <strong className="text-[#111111]">{info.committee_name}</strong> committee</> : null}.
      </p>
      <JoinForm token={token} orgName={info.org_name} />
    </Shell>
  );
}
