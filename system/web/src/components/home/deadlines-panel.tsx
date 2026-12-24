import Link from "next/link";
import { useRouter } from "next/navigation";
import { TaskRow } from "@/components/tasks/task-row";
import { Panel, smallButton } from "@/components/ui";
import type { DayCount } from "@/lib/home";
import { tasksHref } from "@/lib/tasks-url";
import type { Task } from "@/lib/types";

function WeekBars({ days, timezone }: { days: DayCount[]; timezone: string }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  const fullest = days.reduce((best, day, index) => (day.count > (days[best]?.count ?? 0) ? index : best), 0);
  const short = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: timezone });
  const long = new Intl.DateTimeFormat(undefined, { weekday: "long", timeZone: timezone });
  const noon = (at: number) => at + 43_200_000;
  return (
    <ul className="flex h-34.5 items-end gap-1.5 text-sm sm:gap-2.5" aria-label="Tasks due on each of the next seven days">
      {days.map((day, index) => {
        const fill = index === 0 ? "bg-ink" : index === fullest ? "bg-linear-to-b from-cobalt to-[#9db4ff]" : "bg-ink/15";
        return (
          <li key={day.at} className={`flex min-w-0 flex-1 flex-col items-center gap-1.75 ${index === 0 ? "font-semibold" : "text-ink-2"}`}>
            <span className="sr-only">
              {index === 0 ? "Today" : long.format(noon(day.at))}: {day.count} due
            </span>
            <span aria-hidden className="font-mono font-normal">
              {day.count}
            </span>
            <span aria-hidden className={`w-full rounded-[11px] ${fill}`} style={{ height: day.count ? 14 + (day.count / max) * 74 : 5 }} />
            <span aria-hidden>{index === 0 ? "Today" : short.format(noon(day.at))}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function DeadlinesPanel({
  days,
  upcoming,
  timezone,
  onToggle,
  className,
}: {
  days: DayCount[];
  upcoming: Task[];
  timezone: string;
  onToggle: (task: Task) => void;
  className: string;
}) {
  const router = useRouter();
  return (
    <Panel
      title="Next deadlines"
      description="The coming seven days"
      className={className}
      actions={
        <Link href={tasksHref({ view: "upcoming" })} className={smallButton}>
          See all<span className="sr-only"> upcoming tasks</span>
        </Link>
      }
    >
      <WeekBars days={days} timezone={timezone} />
      {upcoming.length === 0 ? (
        <p className="text-ink-2">No upcoming deadlines.</p>
      ) : (
        <ul className="space-y-2.5">
          {upcoming.map((task) => (
            <TaskRow key={task.id} task={task} brief onToggle={onToggle} onOpen={(t) => router.push(tasksHref({ task: t.id }))} />
          ))}
        </ul>
      )}
    </Panel>
  );
}
