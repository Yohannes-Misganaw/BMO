"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthCard, Field, FormError, SubmitButton } from "@/components/auth-card";
import { linkClass } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { takeFlash } from "@/lib/flash";
import { formatDate } from "@/lib/format";
import { useAuth } from "@/lib/auth-context";

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [deletionDate, setDeletionDate] = useState<string | null>(null);

  useEffect(() => {
    const handle = setTimeout(() => {
      const message = takeFlash();
      if (message) setNotice(message);
    }, 0);
    return () => clearTimeout(handle);
  }, []);

  async function signIn(restore: boolean) {
    setBusy(true);
    setError(null);
    setDeletionDate(null);
    try {
      await login(identifier, password, restore);
      setPassword("");
      setNotice(null);
      router.replace("/");
    } catch (err) {
      const details = err instanceof ApiError && err.code === "deletion_scheduled" ? err.details : null;
      if (details) setDeletionDate((details as { deletionScheduledAt: string }).deletionScheduledAt);
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Sign in"
      subtitle="Your tasks are where you left them."
      art="sea"
      footer={{ text: "New here?", href: "/register", link: "Create an account" }}
    >
      {notice && (
        <p role="status" className="mb-4 rounded-md bg-mint px-4 py-3 text-emerald-deep">
          {notice}
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void signIn(false);
        }}
        className="space-y-4"
      >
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
        {deletionDate && (
          <div role="alert" className="rounded-md bg-amber-soft px-4 py-3 text-amber-deep">
            <p>This account will be deleted on {formatDate(deletionDate)}.</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void signIn(true)}
              className="mt-1 font-semibold underline disabled:opacity-60"
            >
              Keep my account and sign in
            </button>
          </div>
        )}
        <Link href="/forgot-password" className={`inline-block text-sm ${linkClass}`}>
          Forgot your password?
        </Link>
        <SubmitButton busy={busy}>Sign in</SubmitButton>
      </form>
    </AuthCard>
  );
}
