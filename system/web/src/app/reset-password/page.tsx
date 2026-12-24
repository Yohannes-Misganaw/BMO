"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthCard, Field, FormError, SubmitButton } from "@/components/auth-card";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { setFlash } from "@/lib/flash";

export default function ResetPasswordPage() {
  const router = useRouter();
  const { forget } = useAuth();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [linkInvalid, setLinkInvalid] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (password !== repeat) {
      setError("The two passwords do not match.");
      return;
    }
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (!token) {
      setError("This page needs the link from your email.");
      setLinkInvalid(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/password/reset", { method: "POST", body: JSON.stringify({ token, password }) });
      setPassword("");
      setRepeat("");
      setBusy(false);
      setFlash("Password changed. Sign in with the new one.");
      await forget();
      router.replace("/login");
    } catch (err) {
      setError((err as Error).message);
      setLinkInvalid(err instanceof ApiError && err.code === "reset_link_invalid");
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Choose a new password"
      subtitle="You will be signed out on every device."
      footer={{ text: "Remembered it?", href: "/login", link: "Sign in" }}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <Field
          label="New password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          required
        />
        <Field
          label="Repeat it"
          type="password"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          required
        />
        <p className="text-xs text-slate-500">At least 8 characters, with a letter and a digit.</p>
        <FormError message={error} />
        {linkInvalid && (
          <Link href="/forgot-password" className="block text-sm font-medium text-indigo-600 hover:text-indigo-500">
            Request a new link
          </Link>
        )}
        <SubmitButton busy={busy}>Save password</SubmitButton>
      </form>
    </AuthCard>
  );
}
