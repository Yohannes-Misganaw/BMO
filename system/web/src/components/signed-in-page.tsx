"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { AppHeader } from "@/components/app-header";
import { SyncNotices } from "@/components/sync-status";
import { useAuth } from "@/lib/auth-context";
import type { User } from "@/lib/types";

export function SignedInPage({ title, children }: { title?: string; children: (user: User) => React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  if (loading || !user) {
    return <main className="flex flex-1 items-center justify-center text-sm text-slate-500">Loading…</main>;
  }

  return (
    <div className="flex flex-1 flex-col bg-slate-50">
      <AppHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8">
        <SyncNotices />
        {title && <h1 className="mb-6 text-2xl font-semibold text-slate-900">{title}</h1>}
        {children(user)}
      </main>
    </div>
  );
}
