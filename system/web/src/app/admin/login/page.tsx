"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field, FormError, SubmitButton } from "@/components/auth-card";
import { Logo } from "@/components/logo";
import { Glow, linkClass } from "@/components/ui";
import { adminLogin } from "@/lib/admin";

export default function AdminLoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await adminLogin(identifier, password);
      setPassword("");
      router.replace("/admin");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 items-center justify-center p-5">
      <Glow scene="night" />
      <main className="w-full max-w-115 rounded-[38px] bg-ground p-6 sm:p-9.5">
        <Logo />
        <h1 className="mt-5 text-[2.5rem] leading-[1.1] font-light tracking-tight">Administration</h1>
        <p className="mt-2 text-ink-2">Sign in with an administrator account.</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <Field
            label="Email or username"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            autoComplete="username"
            required
          />
          <Field
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
          <FormError message={error} />
          <SubmitButton busy={busy}>Sign in</SubmitButton>
        </form>
        <p className="mt-6 text-sm text-ink-2">
          Looking for your tasks?{" "}
          <Link href="/login" className={linkClass}>
            Go to TaPS
          </Link>
        </p>
      </main>
    </div>
  );
}
