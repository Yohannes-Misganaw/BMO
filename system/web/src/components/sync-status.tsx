"use client";

import { CloudAlertIcon, WifiOff01Icon } from "@hugeicons/core-free-icons";
import { Icon } from "@/components/icon";
import { smallButton } from "@/components/ui";
import { useLocalData } from "@/lib/local/context";

const waiting = (n: number) => `${n} ${n === 1 ? "change" : "changes"} waiting`;

export function SyncStatus() {
  const { ready, online, syncing, pending, trouble, durable, sync } = useLocalData();
  let text = "Saved";
  let [tone, dot] = ["text-ink-2", "bg-emerald"];
  if (!online) {
    text = pending ? `Offline, ${waiting(pending)}` : "Offline";
    [tone, dot] = ["text-amber-deep", "bg-amber"];
  } else if (trouble) {
    text = pending ? `Not saved yet, ${waiting(pending)}` : "Connection trouble";
    [tone, dot] = ["text-red-deep", "bg-red-deep"];
  } else if (!ready) text = "Loading…";
  else if (syncing || pending) text = "Saving…";

  const stuck = !online || trouble !== null;
  const explanation = !durable
    ? "This browser does not let BMO store tasks, so unsent changes are lost when you close the page."
    : stuck
      ? "Your changes are kept on this device and sent automatically once the connection works."
      : "Your tasks are stored in your account and on this device.";

  return (
    <span className={`ml-1.5 flex min-w-0 flex-wrap items-center gap-x-2 text-sm font-semibold ${tone}`} title={explanation}>
      <span role="status" className="flex items-center gap-1.75">
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${dot}`} />
        {text}
        {stuck && <span className="sr-only">. {explanation}</span>}
      </span>
      {stuck && (
        <button type="button" onClick={() => void sync()} className="min-h-6 underline underline-offset-2">
          Try now
        </button>
      )}
    </span>
  );
}

const banner = "flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-md bg-amber-soft px-5 py-3.5";

export function SyncNotices() {
  const { notices, dismiss, durable, online } = useLocalData();
  if (!notices.length && durable && online) return null;
  return (
    <section aria-label="Synchronization messages" className="space-y-2.5">
      {!durable && (
        <p role="alert" className={banner}>
          <Icon icon={CloudAlertIcon} size={20} aria-hidden className="shrink-0" />
          <span className="min-w-0 flex-1">
            This browser does not let BMO store tasks. Keep this page open until your changes show as saved.
          </span>
        </p>
      )}
      {!online && durable && (
        <p role="status" className={banner}>
          <Icon icon={WifiOff01Icon} size={20} aria-hidden className="shrink-0" />
          <span className="min-w-0 flex-1">
            <strong className="font-semibold">You are offline.</strong> Keep working. Changes are kept on this device and sent when you are
            back.
          </span>
        </p>
      )}
      {notices.map((notice) => (
        <div key={notice.id} role="status" className={banner}>
          <Icon icon={CloudAlertIcon} size={20} aria-hidden className="shrink-0" />
          <span className="min-w-0 flex-1 basis-60 break-words">{notice.text}</span>
          <button type="button" onClick={() => void dismiss(notice.id)} className={smallButton}>
            Got it
          </button>
        </div>
      ))}
    </section>
  );
}
