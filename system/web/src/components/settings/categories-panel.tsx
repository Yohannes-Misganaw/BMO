"use client";

import { Delete02Icon, PencilEdit01Icon } from "@hugeicons/core-free-icons";
import { useState } from "react";
import { Icon } from "@/components/icon";
import { failure, LabeledInput, Panel, primaryButton, secondaryButton, smallIconButton, type Status, StatusLine, success } from "@/components/ui";
import { api } from "@/lib/api";
import { useLocalData } from "@/lib/local/context";
import type { Category } from "@/lib/types";

const SWATCHES = ["bg-cobalt", "bg-emerald", "bg-amber", "bg-magenta"];

export function CategoriesPanel() {
  const { categories, tasks, online, sync } = useLocalData();
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<Category | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const tasksIn = (id: string) => [...tasks.values()].filter((t) => t.categoryId === id);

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
    <Panel title="Categories" description="BMO sorts new tasks into these. Academic, Personal and Work are always there.">
      {!online && <p className="text-sm text-amber-deep">Categories can be changed once you are back online.</p>}
      <ul className="space-y-2">
        {categories.map((c, index) => (
          <li key={c.id} className="rounded-[16px] bg-surface py-2 pr-2 pl-4">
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
                  Delete {c.name}? {tasksIn(c.id).length > 0 && `Its ${tasksIn(c.id).length} tasks move to Personal.`}
                </span>
                <button type="button" disabled={busy || !online} className={primaryButton} onClick={() => void remove(c)}>
                  Delete
                </button>
                <button type="button" disabled={busy} className={secondaryButton} onClick={() => setRemoving(null)}>
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex min-h-9 items-center gap-3">
                <span aria-hidden className={`size-3 shrink-0 rounded-[4px] ${SWATCHES[index] ?? "bg-control"}`} />
                <span className="min-w-0 flex-1 font-semibold break-words">{c.name}</span>
                <span className="shrink-0 font-mono text-sm text-ink-2">{tasksIn(c.id).filter((t) => !t.isCompleted).length} open</span>
                {!c.isDefault && (
                  <span className="flex shrink-0">
                    <button
                      type="button"
                      aria-label={`Rename ${c.name}`}
                      disabled={busy}
                      className={smallIconButton}
                      onClick={() => setRenaming({ id: c.id, name: c.name })}
                    >
                      <Icon icon={PencilEdit01Icon} size={15} aria-hidden />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${c.name}`}
                      disabled={busy}
                      className={smallIconButton}
                      onClick={() => setRemoving(c)}
                    >
                      <Icon icon={Delete02Icon} size={15} aria-hidden />
                    </button>
                  </span>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex items-end gap-2.5 [&>label]:flex-1">
        <LabeledInput label="New category" disabled={busy} required maxLength={50} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" disabled={busy || !online || !name.trim()} className={primaryButton}>
          Add
        </button>
      </form>
      <StatusLine status={status} />
    </Panel>
  );
}
