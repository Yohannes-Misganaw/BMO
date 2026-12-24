"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { HeaderSearch } from "@/components/header-search";
import { Logo } from "@/components/logo";
import { NotificationBell } from "@/components/notification-bell";
import { SyncStatus } from "@/components/sync-status";
import type { User } from "@/lib/types";

const PAGES = [
  { href: "/", label: "Home" },
  { href: "/tasks", label: "Tasks" },
  { href: "/insights", label: "Insights" },
  { href: "/settings", label: "Settings" },
];

export function AppHeader({ user }: { user: User }) {
  const pathname = usePathname();
  const current = (href: string) => (pathname === href ? "page" : undefined);

  return (
    <header className="relative z-20 flex flex-wrap items-center gap-x-4 gap-y-3 lg:grid lg:grid-cols-[1fr_auto_1fr]">
      <div className="flex min-w-0 items-center gap-2.5">
        <Link href="/" aria-label="TaPS home" className="rounded-[14px]">
          <Logo />
        </Link>
        <Link
          href="/account"
          aria-current={current("/account")}
          aria-label={`Your account, ${user.displayName ?? user.username}`}
          className={`rounded-full ${pathname === "/account" ? "ring-2 ring-ink" : ""}`}
        >
          <Avatar user={user} size={44} />
        </Link>
        <SyncStatus />
      </div>
      <nav aria-label="Pages" className="order-3 flex w-full justify-between gap-1 sm:justify-start sm:gap-2 lg:order-none lg:w-auto">
        {PAGES.map(({ href, label }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              aria-current={current(href)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-2.5 font-semibold shadow-control max-[22rem]:text-sm sm:px-5 ${
                active ? "border-ink bg-ink text-white" : "border-glass-edge bg-glass text-ink hover:bg-surface"
              }`}
            >
              <span aria-hidden className={`hidden size-1.25 rounded-full sm:block ${active ? "bg-emerald" : "bg-control"}`} />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="contents lg:flex lg:items-center lg:justify-end lg:gap-2.5">
        <div className={`order-4 w-full lg:order-none lg:w-auto ${pathname === "/tasks" ? "" : "hidden lg:block"}`}>
          <HeaderSearch />
        </div>
        <div className="order-2 ml-auto lg:order-none lg:ml-0">
          <NotificationBell />
        </div>
      </div>
    </header>
  );
}
