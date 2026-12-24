"use client";

import { useLocalData } from "@/lib/local/context";

const waiting = (n: number) => `${n} ${n === 1 ? "change" : "changes"} waiting`;

export function SyncStatus() {
  const { ready, online, syncing, pending, trouble, durable, sync } = useLocalData();
  let text = "Saved";
  let tone = "text-slate-600";
  if (!online) {
    text = pending ? `Offline · ${waiting(pending)}` : "Offline";
    tone = "bg-amber-50 text-amber-900";
  } else if (trouble) {
    text = pending ? `Not saved yet · ${waiting(pending)}` : "Connection trouble";
    tone = "bg-rose-50 text-rose-800";
  } else if (!ready) text = "Loading…";
  else if (syncing || pending) text = "Saving…";

  const stuck = !online || trouble !== null;
  const explanation = !durable
    ? "This browser does not let TaPS store tasks, so unsent changes are lost when you close the page."
    : stuck
      ? "Your changes are kept on this device and sent automatically once the connection works."
      : "Your tasks are stored in your account and on this device.";

  return (
    <span className={`flex items-center gap-2 rounded-lg px-2 py-1 text-xs font-medium ${tone}`} title={explanation}>
      <span role="status">
        {text}
        {stuck && <span className="sr-only">. {explanation}</span>}
      </span>
      {stuck && (
        <button type="button" onClick={() => void sync()} className="underline">
          Try now
        </button>
      )}
    </span>
  );
}

export function SyncNotices() {
  const { notices, dismiss, durable } = useLocalData();
  if (!notices.length && durable) return null;
  return (
    <section aria-label="Changes from your other devices" className="mb-6 space-y-2">
      {!durable && (
        <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This browser does not let TaPS store tasks. Keep this page open until your changes show as saved.
        </p>
      )}
      {notices.map((notice) => (
        <div
          key={notice.id}
          role="status"
          className="flex items-start justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          <span className="min-w-0 break-words">{notice.text}</span>
          <button type="button" onClick={() => void dismiss(notice.id)} className="shrink-0 font-medium underline">
            Got it
          </button>
        </div>
      ))}
    </section>
  );
}
