"use client";

import { ComputerIcon, SmartPhone01Icon } from "@hugeicons/core-free-icons";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icon";
import { Badge, cardClass, failure, Panel, smallButton, smallGhostButton, type Status, StatusLine, success } from "@/components/ui";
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
    <Panel title="Signed-in devices" description="Sign out a device you no longer use or do not recognize">
      {sessions && (
        <ul className="space-y-2.5">
          {sessions.map((session) => {
            const device = describeDevice(session.deviceInfo);
            const icon = /Android|iOS/.test(device) ? SmartPhone01Icon : ComputerIcon;
            return (
              <li key={session.id} className={`flex items-center gap-3.5 ${cardClass}`}>
                <Icon icon={icon} size={22} aria-hidden className="shrink-0" />
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold break-words">{device}</h3>
                  <p className="text-sm break-words text-ink-2">
                    {session.ipAddress ?? "Unknown address"}, last active {formatDue(session.lastActiveAt)}
                  </p>
                </div>
                {session.current ? (
                  <Badge tone="mint">This device</Badge>
                ) : (
                  <button type="button" className={smallGhostButton} onClick={() => void revoke(session)}>
                    Sign out<span className="sr-only"> {device}</span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={smallButton} onClick={() => void revokeAll()}>
          Sign out everywhere
        </button>
        <StatusLine status={status} />
      </div>
    </Panel>
  );
}
