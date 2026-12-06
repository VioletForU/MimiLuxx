import Link from "next/link";

export const metadata = { title: "No access · MimiLuxx" };

export default function UnauthorizedPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#E8EAEF] p-6">
      <div className="max-w-md rounded-3xl bg-white p-8 text-center shadow-[0_15px_45px_rgba(0,0,0,0.08)]">
        <h1 className="text-2xl font-black text-[#111111]">You don&apos;t have access to this page</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#6b6b6b]">
          It may belong to an organization you haven&apos;t joined, or need a role you don&apos;t have yet. If you think
          this is a mistake, ask your organization&apos;s president or adviser.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/dashboard" className="rounded-full bg-[#111111] px-5 py-2.5 text-sm font-bold text-white hover:bg-black">
            Back to dashboard
          </Link>
          <Link href="/orgs" className="rounded-full border border-neutral-300 px-5 py-2.5 text-sm font-bold text-[#111111] hover:border-[#111111]">
            My organizations
          </Link>
        </div>
      </div>
    </main>
  );
}
