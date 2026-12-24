"use client";

import { useState } from "react";
import { primaryButton, secondaryButton } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useLocalData } from "@/lib/local/context";
import { blankDraft, newTaskEdits, type TaskDraft } from "@/lib/local/draft";
import { newId } from "@/lib/ids";
import type { Suggestion } from "@/lib/types";
import { TaskEditor } from "./task-editor";

const MAX_TITLE = 200;

type EditorState = { draft: TaskDraft; suggestion: Suggestion | null; notice: string | null; key: number };

export function QuickAdd({ knownTags, onSaved }: { knownTags: string[]; onSaved: (message: string) => void }) {
  const { categories, edit, online } = useLocalData();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [offerQueue, setOfferQueue] = useState(false);

  const openForm = (title: string, notice: string | null = null) => {
    setOfferQueue(false);
    setEditor({ key: Date.now(), suggestion: null, notice, draft: blankDraft(title.slice(0, MAX_TITLE)) });
  };

  async function interpret(event: React.FormEvent) {
    event.preventDefault();
    const input = text.trim();
    if (!input) return;
    if (!online) {
      setEditor(null);
      setOfferQueue(true);
      return;
    }
    setBusy(true);
    try {
      const { suggestion } = await api<{ suggestion: Suggestion }>("/api/ai/parse", {
        method: "POST",
        body: JSON.stringify({ text: input }),
      });
      setOfferQueue(false);
      setEditor({
        key: Date.now(),
        suggestion,
        notice: suggestion.source === "rules" ? "Read with basic rules, without AI. Check the details." : null,
        draft: {
          title: suggestion.title,
          dueAt: suggestion.dueAt,
          estimatedMinutes: suggestion.estimatedMinutes,
          importance: suggestion.importance,
          categoryId: suggestion.categoryId,
          tags: suggestion.tags,
          description: suggestion.description,
          recurrence: null,
          priorityScore: null,
          subtasks: [],
        },
      });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 0 || err.status === 503)) {
        setEditor(null);
        setOfferQueue(true);
      } else {
        openForm(input, err instanceof ApiError && err.status === 429 ? err.message : "That could not be read. Fill in the details below.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveForLater() {
    const input = text.trim();
    if (!input) return;
    await edit({
      type: "task.create",
      taskId: newId(),
      fields: { title: input.slice(0, MAX_TITLE) },
      steps: [],
      interpret: input,
    });
    setOfferQueue(false);
    setText("");
    onSaved("Saved. TaPS fills in the details when AI is available again.");
  }

  async function save(draft: TaskDraft) {
    await edit(...newTaskEdits(draft));
    setEditor(null);
    setText("");
    onSaved(`Added “${draft.title}”`);
  }

  return (
    <section aria-label="Add a task">
      <form onSubmit={interpret} className="flex gap-2">
        <label htmlFor="quick-add" className="sr-only">
          Describe a task
        </label>
        <input
          id="quick-add"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOfferQueue(false);
          }}
          maxLength={500}
          placeholder="e.g. submit data structures assignment by Friday 5pm, takes about 3 hours"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm shadow-sm outline-none placeholder:text-slate-500 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/40"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-50"
        >
          {busy ? "Reading…" : "Add"}
        </button>
      </form>
      {offerQueue && (
        <div role="alert" className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p>
            {online ? "The AI service is not available right now." : "You are offline, so AI cannot read this yet."} TaPS can save
            it as written and fill in the date, category and priority later.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={primaryButton} onClick={() => void saveForLater()}>
              Save as written
            </button>
            <button type="button" className={secondaryButton} onClick={() => openForm(text.trim())}>
              Fill in the details myself
            </button>
          </div>
        </div>
      )}
      {!editor && !offerQueue && (
        <button
          type="button"
          onClick={() => openForm("")}
          className="mt-2 text-xs font-medium text-slate-600 hover:text-slate-800"
        >
          Or use the form
        </button>
      )}
      {editor && (
        <TaskEditor
          key={editor.key}
          initial={editor.draft}
          suggestion={editor.suggestion}
          heading={editor.suggestion ? "Here is what I understood. Adjust anything before saving." : "New task"}
          notice={editor.notice}
          categories={categories}
          knownTags={knownTags}
          onSave={save}
          onCancel={() => setEditor(null)}
        />
      )}
    </section>
  );
}
