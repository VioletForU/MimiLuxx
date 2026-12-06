import TopProgressBar from "@/components/loading/TopProgressBar";
import { OrgHubSkeleton } from "@/components/org/OrgSkeleton";

/**
 * Shown the moment an organization is opened from the Org Page, while the hub layout
 * (organization, access check, roster) loads. Mirrors PageFrame's shell without its
 * data-fetching sidebar so it can paint instantly.
 */
export default function OrgHubLoading() {
  return (
    <div className="min-h-screen bg-[#E8EAEF] py-6">
      <TopProgressBar />
      <div className="mx-auto flex w-full max-w-[1440px] flex-col bg-white px-6 pb-14 pt-8 shadow-[0_25px_60px_rgba(0,0,0,0.12)] lg:px-16">
        <div className="mb-10 flex w-full items-center justify-center">
          <div className="flex select-none items-center text-[44px] font-black leading-none tracking-tight">
            <span className="text-[#111111]">Mimi</span>
            <span className="text-[#E5252A]">Luxx</span>
          </div>
        </div>
        <div className="flex w-full flex-col items-start gap-8 lg:flex-row lg:gap-12">
          <div className="hidden h-[420px] w-[240px] shrink-0 animate-pulse rounded-[28px] bg-[#ECECEF] motion-reduce:animate-none lg:block" />
          <main className="w-full min-w-0 flex-1 lg:pr-4">
            <OrgHubSkeleton />
          </main>
        </div>
      </div>
    </div>
  );
}
