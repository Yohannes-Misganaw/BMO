"use client";

import { Clock01Icon } from "@hugeicons/core-free-icons";
import Link from "next/link";
import { useMemo } from "react";
import { Icon } from "@/components/icon";
import { StackedBars } from "@/components/logo";
import { useNow, useTaskActions } from "@/components/task-actions";
import { linkClass, primaryButton } from "@/components/ui";
import { formatShortDue, isOverdue } from "@/lib/format";
import { doneByDay, dueByDay, dueWithinDays, greeting, homeNotes, oldestOverdue, plannedMinutes } from "@/lib/home";
import { useLocalData } from "@/lib/local/context";
import { countTasks, isAnyDueWithinWeek, nextDeadlines } from "@/lib/local/views";
import { tasksHref } from "@/lib/tasks-url";
import type { Task, User, WeeklyReview } from "@/lib/types";
import { DeadlinesPanel } from "./deadlines-panel";
import { EntryForm } from "./entry-form";
import { FocusPanel, type PlanItem } from "./focus-panel";
import { HomeTiles } from "./home-tiles";
import { useDailyPlan } from "./use-daily-plan";

const DEADLINE_DAYS = 7;
const NOTE_COLORS = { magenta: "bg-magenta", emerald: "bg-emerald", cobalt: "bg-cobalt" };

function FirstTask({ userId }: { userId: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 py-8 text-center">
      <StackedBars className="w-60 max-w-full" onLight />
      <h1 className="text-[clamp(2.25rem,6vw,3.5rem)] leading-[1.05] font-light tracking-tight text-balance">What needs doing first?</h1>
      <p className="max-w-130 text-lg text-ink-2">
        Write one task the way you would say it. BMO finds the date, length and priority, then plans your day.
      </p>
      <EntryForm userId={userId} first />
      <p className="text-sm text-ink-2">
        Already have a list?{" "}
        <Link href="/account" className={linkClass}>
          Import a JSON or CSV file
        </Link>
      </p>
    </div>
  );
}

function Welcome({ user, next, notes, review, now }: {
  user: User;
  next: Task | null;
  notes: ReturnType<typeof homeNotes>;
  review: WeeklyReview | null;
  now: number;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4 px-1 lg:col-span-5 lg:pt-2.5">
      <h1 className="text-[clamp(2.25rem,4.4vw,3.25rem)] leading-[1.05] font-light tracking-tight break-words">
        {greeting(now, user.timezone)}, {user.displayName?.split(" ")[0] || user.username}
      </h1>
      {next && (
        <div className="flex flex-wrap items-center gap-2.5">
          <p className="flex min-h-10 min-w-0 items-center gap-2 rounded-[20px] bg-surface px-4 py-2 text-sm font-semibold">
            <Icon icon={Clock01Icon} size={16} aria-hidden className="shrink-0" />
            <span className="min-w-0 break-words">
              {next.title}
              {next.dueAt && (
                <span className="font-normal text-ink-2">
                  {isOverdue(next.dueAt, false) ? ", was due " : ", due "}
                  <span className="font-mono">{formatShortDue(next.dueAt, now)}</span>
                </span>
              )}
            </span>
          </p>
          <Link href={tasksHref({ task: next.id })} className={primaryButton}>
            Start with it
          </Link>
        </div>
      )}
      <ul className="mt-auto space-y-2 pb-1.5 text-ink-2">
        {review && !review.readAt && (
          <li className="flex items-baseline gap-2.5">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-ink" />
            <Link href="/insights" className={linkClass}>
              Your weekly review is ready
            </Link>
          </li>
        )}
        {notes.map((note) => (
          <li key={note.text} className="flex items-baseline gap-2.5">
            <span aria-hidden className={`size-2 shrink-0 rounded-full ${NOTE_COLORS[note.tone]}`} />
            {note.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HomeBoard({ user }: { user: User }) {
  const { ready, tasks, online } = useLocalData();
  const { present, toggle, toasts } = useTaskActions();
  const { data, generating, error, regenerate } = useDailyPlan();
  const now = useNow();
  const { timezone } = user;

  const facts = useMemo(() => {
    const all = [...present.values()];
    const upcoming = nextDeadlines(all, now, 4);
    return {
      counts: countTasks(all, timezone, now),
      nextDue: upcoming[0] ?? null,
      upcoming: dueWithinDays(upcoming, now, timezone, DEADLINE_DAYS),
      anyDueSoon: isAnyDueWithinWeek(all, now),
      doneDays: doneByDay(all, now, timezone, 14),
      dueDays: dueByDay(all, now, timezone, DEADLINE_DAYS),
      oldest: oldestOverdue(all, now),
    };
  }, [present, now, timezone]);

  if (!ready) {
    return (
      <p role="status" className="py-16 text-center text-ink-2">
        {online ? "Loading your tasks…" : "Connect to the internet once to load your tasks onto this device."}
      </p>
    );
  }
  if (tasks.size === 0) return <FirstTask userId={user.id} />;

  const recommendation = data?.recommendation ?? null;
  const items: PlanItem[] = (recommendation?.items ?? []).flatMap(({ task, rationale }) => {
    const current = present.get(task.id);
    return current ? [{ task: current, rationale }] : [];
  });
  const planned = items.reduce((sum, { task }) => sum + plannedMinutes(task), 0);
  const next = items.find(({ task }) => !task.isCompleted)?.task ?? facts.nextDue;
  const notes = homeNotes({
    overdue: facts.counts.overdue,
    oldest: facts.oldest,
    plan: recommendation && { plannedMinutes: planned, budgetMinutes: recommendation.budgetMinutes },
    days: facts.dueDays,
    now,
    timezone,
  });

  return (
    <div className="grid min-w-0 flex-1 gap-5 lg:grid-cols-12 lg:grid-rows-[auto_1fr]">
      <Welcome user={user} next={next} notes={notes} review={data?.weeklyReview ?? null} now={now} />
      <HomeTiles counts={facts.counts} doneDays={facts.doneDays} oldest={facts.oldest} now={now} timezone={timezone} />
      <FocusPanel
        recommendation={recommendation}
        items={items}
        anyDueSoon={facts.anyDueSoon}
        generating={generating}
        error={error}
        onRegenerate={() => void regenerate()}
        onToggle={toggle}
        className="lg:col-span-7 xl:col-span-5"
      />
      <DeadlinesPanel
        days={facts.dueDays}
        upcoming={facts.upcoming}
        timezone={timezone}
        onToggle={toggle}
        className="lg:col-span-5 xl:col-span-4"
      />
      <section
        aria-label="Add a task"
        className="art art-sea flex min-w-0 flex-col items-center gap-3 rounded-lg border border-white/60 p-5.5 text-center text-white lg:col-span-12 xl:col-span-3"
      >
        <StackedBars className="mt-1 w-44" />
        <h2 className="text-[1.75rem] leading-tight font-light tracking-tight">What needs doing?</h2>
        <p className="max-w-80 text-sm font-medium">Say it in your own words. BMO finds the date, length and priority.</p>
        <EntryForm userId={user.id} />
      </section>
      {toasts}
    </div>
  );
}
