"use client";

import { useState } from "react";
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
    <details className="text-sm text-amber-800" open={skipped.length <= 5}>
      <summary className="cursor-pointer">
        {skipped.length} {skipped.length === 1 ? "record" : "records"} cannot be imported
      </summary>
      <ul className="mt-1 max-h-48 list-disc space-y-0.5 overflow-auto pl-5 text-xs">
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
      link.download = `taps-tasks-${new Date().toISOString().slice(0, 10)}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    });

  const choose = (file: File) =>
    run(async () => {
      setUpload(null);
      const format = file.name.toLowerCase().endsWith(".csv") ? "csv" : "json";
      const tooLarge = "This file is too large. Split it into files smaller than 15 MB.";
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
    <Panel title="Your data" description="Download every task, or bring tasks in from a TaPS export or a CSV file.">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} className={secondaryButton} onClick={() => void download("json")}>
          Export JSON
        </button>
        <button type="button" disabled={busy} className={secondaryButton} onClick={() => void download("csv")}>
          Export CSV
        </button>
        <label className={`${secondaryButton} cursor-pointer focus-within:ring-2 focus-within:ring-indigo-500`}>
          Import a file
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
        <div className="mt-4 space-y-3 rounded-lg bg-slate-50 p-4">
          <p className="text-sm font-medium text-slate-900">
            {upload.name}: {preview.total} {preview.total === 1 ? "task" : "tasks"} ready to import
          </p>
          {preview.newCategories.length > 0 && (
            <p className="text-sm text-slate-600">New categories: {preview.newCategories.join(", ")}</p>
          )}
          {preview.tasks.length > 0 && (
            <ul className="max-h-60 divide-y divide-slate-200 overflow-auto text-sm">
              {preview.tasks.map((task, index) => (
                <li key={index} className="flex justify-between gap-3 py-1.5">
                  <span className={`min-w-0 truncate ${task.isCompleted ? "text-slate-500 line-through" : "text-slate-800"}`}>
                    {task.title}
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">
                    {[task.category, formatDue(task.dueAt)].filter(Boolean).join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {preview.total > preview.tasks.length && (
            <p className="text-xs text-slate-500">Showing the first {preview.tasks.length}.</p>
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
      <div className="mt-3 space-y-2">
        <StatusLine status={status} />
        <SkippedList skipped={skipped} />
      </div>
    </Panel>
  );
}
