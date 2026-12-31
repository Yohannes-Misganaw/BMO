"use client";

import { CpuIcon, DashboardSquare01Icon, Logout01Icon, ScrollIcon, UserMultipleIcon } from "@hugeicons/core-free-icons";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icon";
import { Logo } from "@/components/logo";
import { Glow, headingClass, smallButton } from "@/components/ui";
import { adminLogout, adminToken, onAdminSignedOut } from "@/lib/admin";

const SECTIONS = [
  { href: "/admin", label: "Overview", icon: DashboardSquare01Icon },
  { href: "/admin/users", label: "Users", icon: UserMultipleIcon },
  { href: "/admin/quotas", label: "AI quotas", icon: CpuIcon },
  { href: "/admin/log", label: "Activity log", icon: ScrollIcon },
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
    return (
      <main className="flex flex-1 items-center justify-center text-ink-2">
        <Glow scene="work" />
        Loading…
      </main>
    );
  }

  const item = "flex min-h-11 items-center gap-2 rounded-[14px] px-3 font-semibold whitespace-nowrap lg:gap-3 lg:px-4";

  return (
    <div className="mx-auto grid w-full max-w-400 flex-1 content-start gap-5 p-4 sm:p-6 lg:grid-cols-[14.75rem_minmax(0,1fr)] lg:content-stretch lg:gap-6">
      <Glow scene="work" />
      <a href="#content" className="sr-only z-30 rounded-full bg-ink px-5 py-3 font-semibold text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <header className="glass flex min-w-0 flex-col gap-3 rounded-lg p-3.5 lg:sticky lg:top-6 lg:h-[calc(100dvh-3rem)] lg:gap-6 lg:py-5">
        <p className="flex items-center gap-1.5 px-1.5 text-sm leading-tight text-ink-2">
          <Logo plain />
          <span>
            <span className="block text-xl font-semibold tracking-tight text-ink">BMO</span>
            Administration
          </span>
        </p>
        <nav aria-label="Administration" className="flex flex-wrap gap-1 lg:flex-1 lg:flex-col lg:flex-nowrap">
          {SECTIONS.map(({ href, label, icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={pathname === href ? "page" : undefined}
              className={`${item} ${pathname === href ? "bg-ink text-white" : "text-ink-2 hover:bg-fill"}`}
            >
              <Icon icon={icon} size={18} aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
        <button type="button" onClick={() => void adminLogout()} className={`${item} self-start text-ink-2 hover:bg-fill lg:self-stretch`}>
          <Icon icon={Logout01Icon} size={18} aria-hidden />
          Sign out
        </button>
      </header>
      <main id="content" tabIndex={-1} className="flex min-w-0 flex-col gap-5 outline-none">
        <h1 className={`px-1 lg:pt-2 ${headingClass}`}>{title}</h1>
        {children}
      </main>
    </div>
  );
}

export function LoadState({ error, loading }: { error: string | null; loading: boolean }) {
  if (error) {
    return (
      <p role="alert" className="font-semibold text-red-deep">
        {error}
      </p>
    );
  }
  return loading ? <p className="text-ink-2">Loading…</p> : null;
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
  return (
    <div className="flex justify-end gap-2">
      <button type="button" className={smallButton} disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>
        Newer
      </button>
      <button type="button" className={smallButton} disabled={!hasMore} onClick={() => onChange(offset + limit)}>
        Older
      </button>
    </div>
  );
}
