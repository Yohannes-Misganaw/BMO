"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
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

const WIDE = "(min-width: 64rem)";

function onWideChange(listener: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

export function AppHeader({ user }: { user: User }) {
  const pathname = usePathname();
  const wide = useSyncExternalStore(
    onWideChange,
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
  const current = (href: string) => (pathname === href ? "page" : undefined);

  const pages = (
    <nav key="pages" aria-label="Pages" className="flex w-full justify-between gap-1 sm:justify-start sm:gap-2 lg:w-auto">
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
  );
  const search = (
    <div
      key="search"
      className={`w-full lg:col-start-3 lg:row-start-1 lg:mr-13.5 lg:w-auto lg:justify-self-end ${pathname === "/tasks" ? "" : "hidden lg:block"}`}
    >
      <HeaderSearch />
    </div>
  );
  const bell = (
    <div key="bell" className="ml-auto lg:col-start-3 lg:row-start-1 lg:ml-0 lg:justify-self-end">
      <NotificationBell />
    </div>
  );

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
      {wide ? [pages, search, bell] : [bell, pages, search]}
    </header>
  );
}
