"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge, cardClass, Panel, smallButton } from "@/components/ui";
import { api } from "@/lib/api";
import { cachedApi } from "@/lib/cached";
import { formatDate } from "@/lib/format";
import type { Preferences, ReviewedTask, WeeklyReview } from "@/lib/types";
import { WEEKDAYS } from "@/lib/weekdays";

const LISTED = 5;

function TaskList({ title, total, tasks, tone }: { title: string; total: number; tasks: ReviewedTask[]; tone: string }) {
  return (
    <details className={`rounded-md p-3.5 ${tone}`} name="weekly-review">
      <summary className="list-none rounded-sm">
        <span className="block font-mono text-[1.625rem] leading-tight">{total}</span>
        <span className="text-sm font-semibold underline decoration-dotted underline-offset-4">{title}</span>
      </summary>
      <ul className="mt-2 space-y-1 text-sm">
        {tasks.slice(0, LISTED).map((task) => (
          <li key={task.id} className="break-words">
            {task.title}
          </li>
        ))}
        {total > LISTED && <li>and {total - Math.min(LISTED, tasks.length)} more</li>}
        {total === 0 && <li>None this week</li>}
      </ul>
    </details>
  );
}

export function WeeklyPanel({ className }: { className: string }) {
  const [review, setReview] = useState<WeeklyReview | null>(null);
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      cachedApi<{ review: WeeklyReview | null }>("/api/insights/weekly-review"),
      cachedApi<{ preferences: Preferences }>("/api/preferences"),
    ])
      .then(([{ data: r, savedAt }, { data: p }]) => {
        setReview(r.review);
        setPrefs(p.preferences);
        if (r.review && !r.review.readAt && !savedAt) {
          void api(`/api/insights/weekly-review/${r.review.id}/read`, { method: "POST" })
            .then(() => Promise.all([cachedApi("/api/insights/weekly-review"), cachedApi("/api/dashboard")]))
            .catch(() => undefined);
        }
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <Panel
      title="Weekly review"
      description={review && `${formatDate(review.periodStart)} to ${formatDate(review.periodEnd)}`}
      actions={review?.source === "openai" && <Badge tone="lilac">Written by AI</Badge>}
      className={className}
    >
      {error && (
        <p role="alert" className="font-semibold text-red-deep">
          {error}
        </p>
      )}
      {!error && !prefs && <p className="text-ink-2">Loading your review…</p>}
      {prefs && !review && (
        <p className="text-lg">
          Your first review arrives {WEEKDAYS[prefs.weeklyReviewDay]} at <span className="font-mono">{prefs.weeklyReviewTime}</span>.
        </p>
      )}
      {review && (
        <>
          {review.summary && <p className="text-[1.3125rem] leading-snug break-words">{review.summary}</p>}
          {review.notice && <p className="text-ink-2">{review.notice}</p>}
          <div className="grid grid-cols-1 items-start gap-2.5 sm:grid-cols-3">
            <TaskList title="Completed" total={review.counts.completed} tasks={review.completed} tone="bg-mint" />
            <TaskList title="Deferred" total={review.counts.deferred} tasks={review.deferred} tone="bg-lilac" />
            <TaskList title="Overdue" total={review.counts.overdue} tasks={review.overdue} tone="bg-red-soft" />
          </div>
          {review.suggestions.length > 0 && (
            <div>
              <h3 className="mb-2.5 font-semibold">For next week</h3>
              <ul className="space-y-2.5">
                {review.suggestions.map((suggestion, index) => (
                  <li key={index} className={`${cardClass} break-words`}>
                    {suggestion}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {prefs && (
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-3.5 text-sm">
          <p>
            <span className="block font-semibold">Review ready every</span>
            <span className="text-ink-2">
              {WEEKDAYS[prefs.weeklyReviewDay]} at <span className="font-mono">{prefs.weeklyReviewTime}</span>
            </span>
          </p>
          <Link href="/settings" className={smallButton}>
            Change<span className="sr-only"> when the review is ready</span>
          </Link>
        </div>
      )}
    </Panel>
  );
}
