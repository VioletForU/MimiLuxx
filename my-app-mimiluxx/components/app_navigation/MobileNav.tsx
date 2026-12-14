"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import SidebarLogout from "@/app/dashboard/SidebarLogout";

const P = {
  home: "M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z",
  org: "M20 6h-4V4c0-1.11-.89-2-2-2h-4c-1.11 0-2 .89-2 2v2H4c-1.11 0-1.99.89-1.99 2L2 19c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-6 0h-4V4h4v2z",
  file: "M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z",
  bell: "M12 22c1.1 0 2-.9 2-2h-4c0 1.1.89 2 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z",
  more: "M6 10c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm12 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm-6 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z",
  logout: "M10.09 15.59L11.5 17l5-5-5-5-1.41 1.41L12.67 11H3v2h9.67l-2.58 2.59zM19 3H5c-1.11 0-2 .9-2 2v4h2V5h14v14H5v-4H3v4c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z",
};

const TABS = [
  { href: "/dashboard", label: "Home", icon: P.home },
  { href: "/orgs", label: "Orgs", icon: P.org },
  { href: "/tasks", label: "Tasks", icon: P.file },
  { href: "/notifications", label: "Alerts", icon: P.bell },
];

function Icon({ d }: { d: string }) {
  return (
    <svg className="size-6" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export default function MobileNav({ unread, isAdmin }: { unread: number; isAdmin: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const isOn = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const tab = "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition active:scale-95";
  const more = [
    { href: "/approvals/overdue", label: "Approvals" },
    { href: "/announcements", label: "Announcements" },
    { href: "/settings", label: "Settings" },
    ...(isAdmin ? [{ href: "/admin/users", label: "Admin" }] : []),
  ];

  return (
    <div className="lg:hidden">
      {open && (
        <div className="fixed inset-0 z-40 bg-black/40" onClick={() => setOpen(false)} aria-hidden="true" />
      )}
      {open && (
        <div role="dialog" aria-label="More" className="mobile-sheet fixed inset-x-3 bottom-[4.75rem] z-50 rounded-3xl bg-white p-2 shadow-[0_20px_50px_rgba(0,0,0,0.3)]">
          {more.map((m) => (
            <Link key={m.href} href={m.href} onClick={() => setOpen(false)} className="flex min-h-12 items-center rounded-2xl px-4 text-[15px] font-extrabold text-[#111] active:bg-[#F4F4F6]">
              {m.label}
            </Link>
          ))}
          <div className="mt-1 border-t border-[#F0F0F2] pt-1">
            <SidebarLogout>
              <svg className="size-6 text-[#E5252A]" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d={P.logout} /></svg>
              <span>Logout</span>
            </SidebarLogout>
          </div>
        </div>
      )}

      <nav aria-label="Primary" className="mobile-nav fixed inset-x-0 bottom-0 z-50 flex border-t border-[#EDEDED] bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur">
        {TABS.map((t) => {
          const on = isOn(t.href);
          return (
            <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} className={`${tab} ${on ? "text-[#E5252A]" : "text-[#6b6b6b]"}`}>
              <Icon d={t.icon} />
              {t.label}
              {t.href === "/notifications" && unread > 0 && (
                <span className="absolute right-[22%] top-1.5 rounded-full bg-[#E5252A] px-1.5 text-[10px] leading-4 text-white" aria-label={`${unread} unread`}>
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
              {on && <span className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-[#E5252A]" />}
            </Link>
          );
        })}
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={`${tab} ${open ? "text-[#E5252A]" : "text-[#6b6b6b]"}`}>
          <Icon d={P.more} />
          More
        </button>
      </nav>
    </div>
  );
}