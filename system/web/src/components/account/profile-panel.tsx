"use client";

import { Upload01Icon } from "@hugeicons/core-free-icons";
import { useState } from "react";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icon";
import {
  DayWindow,
  failure,
  inputClass,
  labelClass,
  LabeledInput,
  Panel,
  primaryButton,
  smallButton,
  smallGhostButton,
  type Status,
  StatusLine,
  success,
  Toggle,
} from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { User } from "@/lib/types";

const MAX_PICTURE_BYTES = 1024 * 1024;
const PICTURE_TYPES = ["image/png", "image/jpeg", "image/webp"];

function timeZones(current: string): string[] {
  const all = Intl.supportedValuesOf("timeZone");
  return all.includes(current) ? all : [current, ...all];
}

export function ProfilePanel({ user }: { user: User }) {
  const { setUser } = useAuth();
  const [form, setForm] = useState({
    displayName: user.displayName ?? "",
    email: user.email,
    timezone: user.timezone,
    hasHours: user.workStart !== null,
    workStart: user.workStart ?? "09:00",
    workEnd: user.workEnd ?? "17:00",
    password: "",
  });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [pictureBusy, setPictureBusy] = useState(false);
  const [pictureStatus, setPictureStatus] = useState<Status>(null);
  const emailChanged = form.email.trim().toLowerCase() !== user.email.toLowerCase();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (form.hasHours && form.workStart >= form.workEnd) {
      setStatus({ kind: "error", text: "Working hours must start before they end." });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const res = await api<{ user: User }>("/api/auth/me", {
        method: "PATCH",
        body: JSON.stringify({
          displayName: form.displayName.trim() || null,
          timezone: form.timezone,
          workHours: form.hasHours ? { start: form.workStart, end: form.workEnd } : null,
          ...(emailChanged && { email: form.email.trim(), password: form.password }),
        }),
      });
      setUser(res.user);
      setForm((f) => ({ ...f, password: "" }));
      setStatus(success("Profile saved."));
    } catch (error) {
      setStatus(failure(error));
    } finally {
      setBusy(false);
    }
  }

  async function changePicture(file: File | null) {
    if (file && !PICTURE_TYPES.includes(file.type)) {
      setPictureStatus({ kind: "error", text: "Use a PNG, JPEG or WebP image." });
      return;
    }
    if (file && file.size > MAX_PICTURE_BYTES) {
      setPictureStatus({ kind: "error", text: "Use an image smaller than 1 MB." });
      return;
    }
    setPictureBusy(true);
    setPictureStatus(null);
    try {
      const res = await api<{ user: User }>(
        "/api/auth/me/avatar",
        file ? { method: "PUT", body: file, headers: { "content-type": file.type } } : { method: "DELETE" },
      );
      setUser(res.user);
    } catch (error) {
      setPictureStatus(failure(error));
    } finally {
      setPictureBusy(false);
    }
  }

  return (
    <Panel title="Profile" description="Your working hours shape when reminders arrive">
      <div className="flex flex-wrap items-center gap-4 rounded-md bg-surface p-4">
        <Avatar user={user} size={44} />
        <div className="min-w-32 flex-1">
          <h3 className="font-semibold">Photo</h3>
          <p className="text-sm text-ink-2">PNG, JPEG or WebP, up to 1 MB</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className={`${smallButton} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-cobalt`}>
            <Icon icon={Upload01Icon} size={15} aria-hidden />
            {user.avatarUpdatedAt ? "Change photo" : "Upload a photo"}
            <input
              type="file"
              accept={PICTURE_TYPES.join(",")}
              disabled={pictureBusy}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void changePicture(file);
              }}
            />
          </label>
          {user.avatarUpdatedAt && (
            <button type="button" disabled={pictureBusy} className={smallGhostButton} onClick={() => void changePicture(null)}>
              Remove
            </button>
          )}
        </div>
        <StatusLine status={pictureStatus} />
      </div>

      <form onSubmit={save} className="flex flex-1 flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <LabeledInput
            label="Display name"
            value={form.displayName}
            maxLength={100}
            autoComplete="name"
            onChange={(e) => setForm({ ...form, displayName: e.target.value })}
          />
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className={labelClass}>Time zone</span>
            <select value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} className={inputClass}>
              {timeZones(form.timezone).map((zone) => (
                <option key={zone}>{zone}</option>
              ))}
            </select>
          </label>
          <LabeledInput
            label="Email"
            type="email"
            required
            value={form.email}
            autoComplete="email"
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
          {emailChanged && (
            <LabeledInput
              label="Current password, to change the email"
              type="password"
              required
              value={form.password}
              autoComplete="current-password"
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          )}
        </div>

        <fieldset className="flex flex-col gap-4 rounded-md bg-surface p-4.5">
          <legend className="sr-only">Working hours</legend>
          <Toggle
            label="Working hours"
            note="Plan reminders within these hours"
            checked={form.hasHours}
            onChange={(e) => setForm({ ...form, hasHours: e.target.checked })}
          />
          {form.hasHours && (
            <>
              <DayWindow start={form.workStart || "00:00"} end={form.workEnd || "00:00"} tone="emerald" />
              <div className="grid grid-cols-2 gap-3">
                <LabeledInput
                  label="From"
                  type="time"
                  required
                  value={form.workStart}
                  onChange={(e) => setForm({ ...form, workStart: e.target.value })}
                  className="font-mono"
                />
                <LabeledInput
                  label="Until"
                  type="time"
                  required
                  value={form.workEnd}
                  onChange={(e) => setForm({ ...form, workEnd: e.target.value })}
                  className="font-mono"
                />
              </div>
            </>
          )}
        </fieldset>

        <div className="mt-auto flex flex-wrap items-center justify-end gap-3">
          <StatusLine status={status} />
          <button type="submit" disabled={busy} className={primaryButton}>
            Save profile
          </button>
        </div>
      </form>
    </Panel>
  );
}
