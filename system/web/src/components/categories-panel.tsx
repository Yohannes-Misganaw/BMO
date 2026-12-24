"use client";

import { useState } from "react";
import { failure, LabeledInput, Panel, primaryButton, secondaryButton, type Status, StatusLine, success } from "@/components/ui";
import { api } from "@/lib/api";
import { useLocalData } from "@/lib/local/context";
import type { Category } from "@/lib/types";

export function CategoriesPanel() {
  const { categories, tasks, online, sync } = useLocalData();
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<Category | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const taskCount = (id: string) => [...tasks.values()].filter((t) => t.categoryId === id).length;

  async function run(path: string, init: RequestInit, done: string) {
    setBusy(true);
    setStatus(null);
    try {
      await sync();
      await api(`/api/categories${path}`, init);
      await sync();
      setStatus(success(done));
      return true;
    } catch (error) {
      setStatus(failure(error));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (await run("", { method: "POST", body: JSON.stringify({ name: name.trim() }) }, `Added ${name.trim()}.`)) setName("");
  }

  async function rename(event: React.FormEvent) {
    event.preventDefault();
    if (!renaming) return;
    const body = JSON.stringify({ name: renaming.name.trim() });
    if (await run(`/${renaming.id}`, { method: "PATCH", body }, `Renamed to ${renaming.name.trim()}.`)) setRenaming(null);
  }

  async function remove(category: Category) {
    if (await run(`/${category.id}`, { method: "DELETE" }, `Deleted ${category.name}.`)) setRemoving(null);
  }

  return (
    <Panel title="Categories" description="TaPS sorts new tasks into these. Academic, Personal and Work are always there.">
      {!online && <p className="mb-3 text-sm text-amber-800">Categories can be changed once you are back online.</p>}
      <ul className="divide-y divide-slate-100">
        {categories.map((c) => (
          <li key={c.id} className="py-2 text-sm text-slate-800">
            {renaming?.id === c.id ? (
              <form onSubmit={rename} className="flex flex-wrap items-end gap-2">
                <LabeledInput
                  label={`New name for ${c.name}`}
                  autoFocus
                  required
                  maxLength={50}
                  disabled={busy}
                  value={renaming.name}
                  onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
                />
                <button type="submit" disabled={busy || !online || !renaming.name.trim()} className={primaryButton}>
                  Rename
                </button>
                <button type="button" disabled={busy} className={secondaryButton} onClick={() => setRenaming(null)}>
                  Cancel
                </button>
              </form>
            ) : removing?.id === c.id ? (
              <div role="group" aria-label={`Delete ${c.name}`} className="flex flex-wrap items-center gap-2">
                <span>
                  Delete {c.name}? {taskCount(c.id) > 0 && `Its ${taskCount(c.id)} tasks move to Personal.`}
                </span>
                <button type="button" disabled={busy || !online} className={primaryButton} onClick={() => void remove(c)}>
                  Delete
                </button>
                <button type="button" disabled={busy} className={secondaryButton} onClick={() => setRemoving(null)}>
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate">
                  {c.name} <span className="text-slate-600">{taskCount(c.id)}</span>
                </span>
                {!c.isDefault && (
                  <span className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      aria-label={`Rename ${c.name}`}
                      disabled={busy}
                      className={secondaryButton}
                      onClick={() => setRenaming({ id: c.id, name: c.name })}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${c.name}`}
                      disabled={busy}
                      className={secondaryButton}
                      onClick={() => setRemoving(c)}
                    >
                      Delete
                    </button>
                  </span>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-4 flex flex-wrap items-end gap-2">
        <LabeledInput label="New category" disabled={busy} required maxLength={50} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" disabled={busy || !online || !name.trim()} className={primaryButton}>
          Add
        </button>
      </form>
      <div className="mt-3">
        <StatusLine status={status} />
      </div>
    </Panel>
  );
}
