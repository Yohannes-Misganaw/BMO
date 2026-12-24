"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { dangerButton, failure, LabeledInput, Panel, secondaryButton, type Status, StatusLine } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { setFlash } from "@/lib/flash";

export function DeletePanel() {
  const { forget } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  function close() {
    setOpen(false);
    setPassword("");
    setStatus(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      await api("/api/auth/me", { method: "DELETE", body: JSON.stringify({ password }) });
      close();
      setBusy(false);
      setFlash("Your account will be removed within 30 days. Sign in before then to restore it.");
      await forget({ discardChanges: true });
      router.replace("/login");
    } catch (error) {
      setStatus(failure(error));
      setBusy(false);
    }
  }

  return (
    <Panel
      title="Delete account"
      description="Signs you out everywhere and permanently removes your account and all its data within 30 days. Until then you can sign in to restore it."
    >
      {open ? (
        <form onSubmit={submit} className="space-y-3">
          <LabeledInput
            label="Enter your password to confirm"
            type="password"
            required
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full max-w-xs"
          />
          <div className="flex items-center gap-2">
            <button type="submit" disabled={busy} className={dangerButton}>
              Delete my account
            </button>
            <button type="button" disabled={busy} className={secondaryButton} onClick={close}>
              Cancel
            </button>
          </div>
          <StatusLine status={status} />
        </form>
      ) : (
        <button type="button" className="text-sm font-medium text-rose-700 hover:underline" onClick={() => setOpen(true)}>
          Delete account…
        </button>
      )}
    </Panel>
  );
}
