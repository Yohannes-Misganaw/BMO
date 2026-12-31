"use client";

import { Target02Icon } from "@hugeicons/core-free-icons";
import { useState } from "react";
import { Badge, cardClass, Panel, Tile } from "@/components/ui";
import { priorityLevel } from "@/lib/format";
import { useLocalData } from "@/lib/local/context";
import type { TaskDraft } from "@/lib/local/draft";
import { priorityReasons } from "@/lib/reasons";
import type { Suggestion } from "@/lib/types";
import { TaskEditor } from "./task-editor";
import type { OpenEditor, TaskEntry } from "./use-task-entry";

const TICKS = 32;
const TICK_HEIGHTS = [24, 36, 20, 44, 28, 16, 40, 52, 32, 22, 46, 60, 38, 24, 50, 34];
const SCORED_FIELDS = ["dueAt", "estimatedMinutes", "importance", "categoryId"] as const;

function ScoreTicks({ score }: { score: number }) {
  return (
    <svg viewBox="0 0 320 84" aria-hidden strokeWidth="4" strokeLinecap="round">
      {Array.from({ length: TICKS }, (_, index) => {
        const reached = (index + 1) / TICKS <= score / 100;
        const x = 5 + index * 10;
        return (
          <path
            key={index}
            d={`M${x} 82V${82 - TICK_HEIGHTS[index % TICK_HEIGHTS.length]!}`}
            className={reached ? "stroke-lime" : "stroke-white/30"}
          />
        );
      })}
    </svg>
  );
}

function ExpectedPriority({ suggestion, draft, now }: { suggestion: Suggestion; draft: TaskDraft; now: number }) {
  const own = draft.priorityScore;
  const score = Math.round(own ?? suggestion.priorityScore);
  const changed = SCORED_FIELDS.some((name) => draft[name] !== suggestion[name]);
  return (
    <aside aria-label="Expected priority" className="flex min-w-0 flex-col gap-5">
      <Tile
        tone="night"
        icon={Target02Icon}
        label="Expected priority"
        value={score}
        detail={`${priorityLevel(score).label}${own === null ? ", out of 100" : ", set by you"}`}
      >
        <ScoreTicks score={score} />
      </Tile>
      <Panel title="What it is based on">
        {own === null ? (
          <ul className="space-y-2.5">
            {priorityReasons(draft, now).map((reason) => (
              <li key={reason.title} className={cardClass}>
                <h3 className="text-sm font-semibold">{reason.title}</h3>
                <p className="text-sm text-ink-2">{reason.text}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-ink-2">You chose this priority, so BMO leaves it alone.</p>
        )}
        {own === null && (
          <p role="status" className="text-sm text-ink-2">
            {changed
              ? "You changed the details, so the score is worked out again when you save."
              : "How often you finish tasks in this category counts a little too. You can always set the priority yourself."}
          </p>
        )}
      </Panel>
    </aside>
  );
}

export function AddTask({ entry, editor, knownTags, now }: { entry: TaskEntry; editor: OpenEditor; knownTags: string[]; now: number }) {
  const { categories } = useLocalData();
  const [draft, setDraft] = useState(editor.draft);
  const { suggestion } = editor;

  return (
    <div className={`grid min-w-0 flex-1 items-start gap-5 ${suggestion ? "xl:grid-cols-[minmax(0,1fr)_23.75rem]" : "max-w-4xl"}`}>
      <div className="flex min-w-0 flex-col gap-3.5">
        {suggestion && (
          <p className="ml-auto max-w-155 rounded-[24px_24px_6px_24px] bg-ink px-5.5 py-4 leading-snug font-medium break-words text-white">
            <span className="sr-only">You wrote: </span>
            {editor.said}
          </p>
        )}
        <Panel
          title={suggestion ? "Here is what I understood" : "New task"}
          description={suggestion ? "Change anything before you save it" : undefined}
          actions={suggestion && <Badge tone="mint">{suggestion.source === "openai" ? "Read by AI" : "Read with rules"}</Badge>}
        >
          <TaskEditor
            initial={editor.draft}
            suggestion={suggestion}
            heading={suggestion ? "Check what BMO understood" : "Fill in what you know. Only the title is needed."}
            notice={editor.notice}
            categories={categories}
            knownTags={knownTags}
            onSave={entry.save}
            onCancel={entry.cancel}
            onChange={setDraft}
          />
        </Panel>
      </div>
      {suggestion && <ExpectedPriority suggestion={suggestion} draft={draft} now={now} />}
    </div>
  );
}
