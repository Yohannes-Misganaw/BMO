"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { NotificationBell } from "@/components/notification-bell";
import { SyncStatus } from "@/components/sync-status";
import { useAuth } from "@/lib/auth-context";

export function AppHeader() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const current = (href: string) => (pathname === href ? "page" : undefined);

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-y-1 px-4 py-3">
        <Link href="/" className="text-sm font-semibold tracking-wide text-indigo-600">
          TaPS
        </Link>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <SyncStatus />
          <NotificationBell />
          <Link href="/insights" aria-current={current("/insights")} className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700">
            Insights
          </Link>
          <Link href="/settings" aria-current={current("/settings")} className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700">
            Settings
          </Link>
          {user && (
            <Link
              href="/account"
              aria-current={current("/account")}
              className="flex items-center gap-2 rounded-lg px-2 py-1 text-slate-600 hover:bg-slate-100 hover:text-slate-800"
            >
              <Avatar user={user} size={24} />
              <span className="max-w-32 truncate">{user.displayName ?? user.username}</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => void logout().then((done) => done && router.replace("/login"))}
            className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
