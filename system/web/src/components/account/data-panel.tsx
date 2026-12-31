"use client";

import { Download01Icon, Upload01Icon } from "@hugeicons/core-free-icons";
import { useState } from "react";
import { Icon } from "@/components/icon";
import { failure, Panel, primaryButton, secondaryButton, type Status, StatusLine, success } from "@/components/ui";
import { api, apiBlob } from "@/lib/api";
import { formatDue } from "@/lib/format";
import type { ImportPreview, SkippedRecord } from "@/lib/types";

type Format = "json" | "csv";
type Upload = { name: string; format: Format; content: string; preview: ImportPreview };

const MAX_REQUEST_BYTES = 20 * 1024 * 1024;

function SkippedList({ skipped }: { skipped: SkippedRecord[] }) {
  if (!skipped.length) return null;
  return (
    <details className="text-sm text-amber-deep" open={skipped.length <= 5}>
      <summary className="cursor-pointer">
        {skipped.length} {skipped.length === 1 ? "record" : "records"} cannot be imported
      </summary>
      <ul className="mt-1 max-h-48 list-disc space-y-0.5 overflow-auto pl-5">
        {skipped.map((s) => (
          <li key={s.record}>
            Record {s.record}
            {s.title && ` (“${s.title}”)`}: {s.reason}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function DataPanel() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [upload, setUpload] = useState<Upload | null>(null);
  const [skipped, setSkipped] = useState<SkippedRecord[]>([]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setStatus(null);
    setSkipped([]);
    try {
      await action();
    } catch (error) {
      setStatus(failure(error));
    } finally {
      setBusy(false);
    }
  }

  const download = (format: Format) =>
    run(async () => {
      const blob = await apiBlob(`/api/data/export?format=${format}`);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `bmo-tasks-${new Date().toISOString().slice(0, 10)}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    });

  const choose = (file: File) =>
    run(async () => {
      setUpload(null);
      const format = file.name.toLowerCase().endsWith(".csv") ? "csv" : "json";
      const tooLarge = "This file is too large to import. Split it into smaller files.";
      if (file.size > MAX_REQUEST_BYTES) throw new Error(tooLarge);
      const content = await file.text();
      const body = JSON.stringify({ format, content });
      if (new Blob([body]).size > MAX_REQUEST_BYTES) throw new Error(tooLarge);
      const preview = await api<ImportPreview>("/api/data/import/preview", {
        method: "POST",
        body,
      });
      setUpload({ name: file.name, format, content, preview });
    });

  const confirm = (pending: Upload) =>
    run(async () => {
      const res = await api<{ imported: number; skipped: SkippedRecord[] }>("/api/data/import", {
        method: "POST",
        body: JSON.stringify({ format: pending.format, content: pending.content }),
      });
      setUpload(null);
      setSkipped(res.skipped);
      setStatus(success(`Imported ${res.imported} ${res.imported === 1 ? "task" : "tasks"}.`));
    });

  const preview = upload?.preview;

  return (
    <Panel title="Your data" description="Take it with you, or bring tasks in from a BMO export or a CSV file">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} className={secondaryButton} onClick={() => void download("json")}>
          <Icon icon={Download01Icon} size={16} aria-hidden />
          Export as JSON
        </button>
        <button type="button" disabled={busy} className={secondaryButton} onClick={() => void download("csv")}>
          <Icon icon={Download01Icon} size={16} aria-hidden />
          Export as CSV
        </button>
        <label className={`${secondaryButton} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-cobalt`}>
          <Icon icon={Upload01Icon} size={16} aria-hidden />
          Import tasks
          <input
            type="file"
            accept=".json,.csv"
            disabled={busy}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void choose(file);
            }}
          />
        </label>
      </div>

      {upload && preview && (
        <div className="space-y-3 rounded-md bg-surface p-4">
          <p className="font-semibold break-words">
            {upload.name}: {preview.total} {preview.total === 1 ? "task" : "tasks"} ready to import
          </p>
          {preview.newCategories.length > 0 && (
            <p className="text-sm text-ink-2">New categories: {preview.newCategories.join(", ")}</p>
          )}
          {preview.tasks.length > 0 && (
            <ul tabIndex={0} aria-label="Tasks to import" className="max-h-60 divide-y divide-line overflow-auto text-sm">
              {preview.tasks.map((task, index) => (
                <li key={index} className="flex justify-between gap-3 py-1.5">
                  <span className={`min-w-0 truncate ${task.isCompleted ? "text-ink-2 line-through" : ""}`}>
                    {task.title}
                  </span>
                  <span className="shrink-0 text-xs text-ink-2">
                    {[task.category, formatDue(task.dueAt)].filter(Boolean).join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {preview.total > preview.tasks.length && (
            <p className="text-xs text-ink-2">Showing the first {preview.tasks.length}.</p>
          )}
          <SkippedList skipped={preview.skipped} />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || preview.total === 0}
              className={primaryButton}
              onClick={() => void confirm(upload)}
            >
              Import {preview.total} {preview.total === 1 ? "task" : "tasks"}
            </button>
            <button type="button" disabled={busy} className={secondaryButton} onClick={() => setUpload(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <StatusLine status={status} />
      <SkippedList skipped={skipped} />
    </Panel>
  );
}
