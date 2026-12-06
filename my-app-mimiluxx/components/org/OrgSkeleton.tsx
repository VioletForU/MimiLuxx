const bar = "animate-pulse rounded-xl bg-[#ECECEF] motion-reduce:animate-none";

/** Placeholder for whatever sits under the tab bar (Overview, Tasks, Members, ...). */
export function OrgContentSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <div className={`${bar} h-44 rounded-3xl`} />
        <div className={`${bar} h-64 rounded-3xl`} />
      </div>
      <div className="space-y-6">
        <div className={`${bar} h-40 rounded-3xl`} />
        <div className={`${bar} h-52 rounded-3xl`} />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

/** Placeholder for the whole hub (banner, name, tabs, content) while the organization itself loads. */
export function OrgHubSkeleton() {
  return (
    <div role="status" aria-label="Loading organization">
      <div className={`${bar} h-40 rounded-[28px] sm:h-56`} />
      <div className="relative flex flex-wrap items-end gap-x-5 gap-y-4 px-2 sm:px-6">
        <div className={`${bar} -mt-12 size-24 shrink-0 rounded-[26px] ring-4 ring-white sm:-mt-14 sm:size-28`} />
        <div className="min-w-0 flex-1 space-y-2 pt-3">
          <div className={`${bar} h-8 w-64 max-w-full`} />
          <div className={`${bar} h-4 w-48 max-w-full`} />
        </div>
      </div>
      <div className="mt-6 flex gap-1 border-b border-neutral-200 px-1 pb-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className={`${bar} h-5 w-20`} />
        ))}
      </div>
      <div className="mt-8">
        <OrgContentSkeleton />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
