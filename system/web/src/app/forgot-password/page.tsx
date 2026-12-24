"use client";

import { useState } from "react";
import { AuthCard, Field, FormError, SubmitButton } from "@/components/auth-card";
import { api } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ message: string }>("/api/auth/password/forgot", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setSent(res.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Forgot your password?"
      subtitle="Enter your email and we will send a link that works for one hour."
      footer={{ text: "Remembered it?", href: "/login", link: "Sign in" }}
    >
      {sent ? (
        <p role="status" className="rounded-md bg-mint px-4 py-3.5 text-emerald-deep">
          {sent}
        </p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          <Field
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
          <FormError message={error} />
          <SubmitButton busy={busy}>Send the link</SubmitButton>
        </form>
      )}
    </AuthCard>
  );
}
