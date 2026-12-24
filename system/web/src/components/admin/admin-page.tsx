"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { adminLogout, adminToken, onAdminSignedOut } from "@/lib/admin";

const SECTIONS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/quotas", label: "AI quotas" },
  { href: "/admin/log", label: "Activity log" },
];

export function AdminPage({ title, children }: { title: string; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const leave = () => {
      setReady(false);
      router.replace("/admin/login");
    };
    const handle = setTimeout(() => (adminToken() ? setReady(true) : leave()), 0);
    const stop = onAdminSignedOut(leave);
    return () => {
      clearTimeout(handle);
      stop();
    };
  }, [router]);

  if (!ready) {
    return <main className="flex flex-1 items-center justify-center text-sm text-slate-500">Loading…</main>;
  }

  return (
    <div className="flex flex-1 flex-col bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 text-sm">
          <p className="font-semibold text-slate-900">
            TaPS <span className="font-normal text-slate-600">administration</span>
          </p>
          <nav aria-label="Administration" className="flex flex-wrap gap-1">
            {SECTIONS.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                aria-current={pathname === href ? "page" : undefined}
                className={`rounded-lg px-2 py-1 ${
                  pathname === href ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {label}
              </Link>
            ))}
          </nav>
          <button
            type="button"
            onClick={() => void adminLogout()}
            className="rounded-lg px-2 py-1 text-slate-600 hover:bg-slate-100"
          >
            Sign out
          </button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        <h1 className="mb-6 text-2xl font-semibold text-slate-900">{title}</h1>
        {children}
      </main>
    </div>
  );
}

export function LoadState({ error, loading }: { error: string | null; loading: boolean }) {
  if (error) {
    return (
      <p role="alert" className="text-sm text-rose-700">
        {error}
      </p>
    );
  }
  return loading ? <p className="text-sm text-slate-500">Loading…</p> : null;
}

export function Pager({
  offset,
  limit,
  hasMore,
  onChange,
}: {
  offset: number;
  limit: number;
  hasMore: boolean;
  onChange: (offset: number) => void;
}) {
  if (offset === 0 && !hasMore) return null;
  const button = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 disabled:opacity-50";
  return (
    <div className="mt-4 flex gap-2">
      <button type="button" className={button} disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>
        Newer
      </button>
      <button type="button" className={button} disabled={!hasMore} onClick={() => onChange(offset + limit)}>
        Older
      </button>
    </div>
  );
}
