"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { failure, Panel, secondaryButton, type Status, StatusLine, success } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { describeDevice, formatDue } from "@/lib/format";
import type { Session } from "@/lib/types";

export function SessionsPanel() {
  const { forget } = useAuth();
  const router = useRouter();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [status, setStatus] = useState<Status>(null);

  useEffect(() => {
    api<{ sessions: Session[] }>("/api/auth/sessions")
      .then((res) => setSessions(res.sessions))
      .catch((error) => setStatus(failure(error)));
  }, []);

  async function revoke(session: Session) {
    setStatus(null);
    try {
      await api(`/api/auth/sessions/${session.id}`, { method: "DELETE" });
      setSessions((list) => list?.filter((s) => s.id !== session.id) ?? null);
      setStatus(success(`Signed out ${describeDevice(session.deviceInfo)}.`));
    } catch (error) {
      setStatus(failure(error));
    }
  }

  async function revokeAll() {
    if (!window.confirm("Sign out on every device, including this one?")) return;
    setStatus(null);
    try {
      await api("/api/auth/sessions", { method: "DELETE" });
      await forget();
      router.replace("/login");
    } catch (error) {
      setStatus(failure(error));
    }
  }

  return (
    <Panel title="Signed-in devices" description="Sign out a device you no longer use or do not recognize.">
      {sessions && (
        <ul className="divide-y divide-slate-100">
          {sessions.map((session) => (
            <li key={session.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-900">
                  {describeDevice(session.deviceInfo)}
                  {session.current && <span className="ml-2 text-xs font-normal text-emerald-700">This device</span>}
                </p>
                <p className="text-xs text-slate-500">
                  {session.ipAddress ?? "Unknown address"} · Last active {formatDue(session.lastActiveAt)}
                </p>
              </div>
              {!session.current && (
                <button
                  type="button"
                  className={secondaryButton}
                  onClick={() => void revoke(session)}
                  aria-label={`Sign out ${describeDevice(session.deviceInfo)}`}
                >
                  Sign out
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {sessions?.length === 1 && <p className="mt-1 text-xs text-slate-500">No other active sessions.</p>}
      <div className="mt-3 flex items-center gap-3">
        <button type="button" className={secondaryButton} onClick={() => void revokeAll()}>
          Sign out everywhere
        </button>
        <StatusLine status={status} />
      </div>
    </Panel>
  );
}
