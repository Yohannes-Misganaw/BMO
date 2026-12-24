"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { newId } from "@/lib/ids";
import { useLocalData } from "@/lib/local/context";
import { blankDraft, newTaskEdits, type TaskDraft } from "@/lib/local/draft";
import type { Suggestion } from "@/lib/types";

const MAX_TITLE = 200;

export type OpenEditor = { key: number; said: string; draft: TaskDraft; suggestion: Suggestion | null; notice: string | null };

export function useTaskEntry(onSaved: (message: string) => void) {
  const { edit, online } = useLocalData();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<OpenEditor | null>(null);
  const [offerQueue, setOfferQueue] = useState(false);

  function openForm(title: string, notice: string | null = null) {
    setOfferQueue(false);
    setEditor({ key: Date.now(), said: title, suggestion: null, notice, draft: blankDraft(title.slice(0, MAX_TITLE)) });
  }

  async function read(said: string) {
    const input = said.trim();
    if (!input) return;
    setText(input);
    if (!online) {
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
        said: input,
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
      if (err instanceof ApiError && (err.status === 0 || err.status === 503)) setOfferQueue(true);
      else openForm(input, err instanceof ApiError && err.status === 429 ? err.message : "That could not be read. Fill in the details below.");
    } finally {
      setBusy(false);
    }
  }

  async function saveForLater() {
    const input = text.trim();
    if (!input) return;
    setOfferQueue(false);
    setText("");
    await edit({
      type: "task.create",
      taskId: newId(),
      fields: { title: input.slice(0, MAX_TITLE) },
      steps: [],
      interpret: input,
    });
    onSaved("Saved. TaPS fills in the details when AI is available again.");
  }

  async function save(draft: TaskDraft) {
    await edit(...newTaskEdits(draft));
    setEditor(null);
    setText("");
    onSaved(`Added “${draft.title}”`);
  }

  return {
    text,
    busy,
    online,
    editor,
    offerQueue,
    type: (value: string) => {
      setText(value);
      setOfferQueue(false);
    },
    read,
    openForm,
    saveForLater,
    save,
    cancel: () => setEditor(null),
  };
}

export type TaskEntry = ReturnType<typeof useTaskEntry>;
