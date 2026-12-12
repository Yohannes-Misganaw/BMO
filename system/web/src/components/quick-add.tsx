"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { Category, Suggestion, Task } from "@/lib/types";
import { TaskEditor, type TaskDraft } from "./task-editor";

type EditorState = { draft: TaskDraft; suggestion: Suggestion | null; notice: string | null; key: number };

export function QuickAdd({ categories, onCreated }: { categories: Category[]; onCreated: (task: Task) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<EditorState | null>(null);

  const defaultCategoryId = () =>
    categories.find((c) => c.name === "Personal")?.id ?? categories[0]?.id ?? "";

  const blankDraft = (title: string): TaskDraft => ({
    title,
    dueAt: null,
    estimatedMinutes: null,
    importance: 3,
    categoryId: defaultCategoryId(),
    tags: [],
    description: null,
    recurrence: null,
    subtasks: [],
  });

  async function interpret(event: React.FormEvent) {
    event.preventDefault();
    const input = text.trim();
    if (!input) return;
    setBusy(true);
    try {
      const { suggestion } = await api<{ suggestion: Suggestion }>("/api/ai/parse", {
        method: "POST",
        body: JSON.stringify({ text: input }),
      });
      setEditor({
        key: Date.now(),
        suggestion,
        notice: suggestion.source === "rules" ? "Parsed offline with basic rules. Double-check the details." : null,
        draft: {
          title: suggestion.title,
          dueAt: suggestion.dueAt,
          estimatedMinutes: suggestion.estimatedMinutes,
          importance: suggestion.importance,
          categoryId: suggestion.categoryId,
          tags: suggestion.tags,
          description: suggestion.description,
          recurrence: null,
          subtasks: [],
        },
      });
    } catch (err) {
      const message =
        err instanceof ApiError && (err.status === 429 || err.status === 503)
          ? err.message
          : "Could not interpret that right now. Fill in the details below.";
      setEditor({ key: Date.now(), suggestion: null, notice: message, draft: blankDraft(input.slice(0, 200)) });
    } finally {
      setBusy(false);
    }
  }

  async function save(draft: TaskDraft) {
    const { task } = await api<{ task: Task }>("/api/tasks", {
      method: "POST",
      body: JSON.stringify({
        title: draft.title,
        description: draft.description,
        dueAt: draft.dueAt,
        estimatedMinutes: draft.estimatedMinutes,
        importance: draft.importance,
        categoryId: draft.categoryId || undefined,
        tags: draft.tags,
        recurrence: draft.recurrence ?? undefined,
        subtasks: draft.subtasks,
      }),
    });
    setEditor(null);
    setText("");
    onCreated(task);
  }

  return (
    <section>
      <form onSubmit={interpret} className="flex gap-2">
        <label htmlFor="quick-add" className="sr-only">
          Describe a task
        </label>
        <input
          id="quick-add"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
          placeholder="e.g. submit data structures assignment by Friday 5pm, takes about 3 hours"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm shadow-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-50"
        >
          {busy ? "Reading…" : "Add"}
        </button>
      </form>
      {!editor && (
        <button
          type="button"
          onClick={() => setEditor({ key: Date.now(), suggestion: null, notice: null, draft: blankDraft("") })}
          className="mt-2 text-xs font-medium text-slate-500 hover:text-slate-700"
        >
          Or use the form
        </button>
      )}
      {editor && (
        <TaskEditor
          key={editor.key}
          initial={editor.draft}
          suggestion={editor.suggestion}
          notice={editor.notice}
          categories={categories}
          onSave={save}
          onCancel={() => setEditor(null)}
        />
      )}
    </section>
  );
}
