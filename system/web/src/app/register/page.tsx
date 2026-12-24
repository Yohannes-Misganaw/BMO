"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthCard, Field, FormError, SubmitButton } from "@/components/auth-card";
import { useAuth } from "@/lib/auth-context";

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({ displayName: "", email: "", username: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const update = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await register({ ...form, displayName: form.displayName.trim() || undefined });
      setForm({ displayName: "", email: "", username: "", password: "" });
      router.replace("/");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard
      title="Create your account"
      subtitle="Type tasks the way you think. TaPS handles the rest."
      footer={{ text: "Already have an account?", href: "/login", link: "Sign in" }}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Name (optional)" value={form.displayName} onChange={update("displayName")} autoComplete="name" />
        <Field label="Email" type="email" value={form.email} onChange={update("email")} autoComplete="email" required />
        <Field
          label="Username"
          value={form.username}
          onChange={update("username")}
          autoComplete="username"
          minLength={3}
          pattern="[A-Za-z0-9_.\-]+"
          required
        />
        <Field
          label="Password"
          type="password"
          value={form.password}
          onChange={update("password")}
          autoComplete="new-password"
          minLength={8}
          required
        />
        <p className="text-xs text-slate-500">At least 8 characters, with a letter and a digit.</p>
        <FormError message={error} />
        <SubmitButton busy={busy}>Create account</SubmitButton>
      </form>
    </AuthCard>
  );
}
