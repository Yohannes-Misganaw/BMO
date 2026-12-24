"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { AppHeader } from "@/components/app-header";
import { SyncNotices } from "@/components/sync-status";
import { Glow, type GlowScene, headingClass } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import type { User } from "@/lib/types";

export function SignedInPage({
  title,
  scene,
  children,
}: {
  title?: string;
  scene: GlowScene;
  children: (user: User) => React.ReactNode;
}) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <main className="flex flex-1 items-center justify-center text-ink-2">
        <Glow scene={scene} />
        Loading…
      </main>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-400 flex-1 flex-col gap-5 px-4 py-5 sm:px-8 sm:py-7 lg:gap-6">
      <Glow scene={scene} />
      <a href="#content" className="sr-only z-30 rounded-full bg-ink px-5 py-3 font-semibold text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <AppHeader user={user} />
      <main id="content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col gap-5 outline-none">
        <SyncNotices />
        {title && <h1 className={`px-1 ${headingClass}`}>{title}</h1>}
        {children(user)}
      </main>
    </div>
  );
}
