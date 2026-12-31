import { CheckmarkCircle02Icon, ClockAlertIcon, Layers01Icon } from "@hugeicons/core-free-icons";
import { Tile } from "@/components/ui";
import type { DayCount } from "@/lib/home";
import { pastDay } from "@/lib/home";
import { tasksHref } from "@/lib/tasks-url";

const percent = new Intl.NumberFormat(undefined, { style: "percent" });
const ARC_DASHES = 34;
const CELLS = 16;

function DoneBlocks({ days }: { days: DayCount[] }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  const rows = Math.min(6, Math.max(3, max));
  const step = 200 / days.length;
  return (
    <svg viewBox="0 0 200 68" role="img" aria-label={`Tasks finished on each of the last ${days.length} days, ${max} at most`}>
      {days.map((day, index) => {
        const blocks = Math.ceil((day.count / max) * Math.min(rows, max));
        return Array.from({ length: blocks }, (_, row) => (
          <rect
            key={`${day.at}-${row}`}
            x={index * step}
            y={68 - (row + 1) * (68 / rows)}
            width={step - 3.6}
            height={68 / rows - 2.6}
            rx="2.6"
            className={index === days.length - 1 ? "fill-white" : "fill-white/50"}
          />
        ));
      })}
    </svg>
  );
}

function OverdueArc({ overdue, open }: { overdue: number; open: number }) {
  const share = open ? overdue / open : 0;
  const lit = share > 0 ? Math.max(1, Math.round(share * ARC_DASHES)) : 0;
  return (
    <svg viewBox="0 0 200 76" role="img" aria-label={`${overdue} of ${open} open tasks are overdue, ${percent.format(share)}`}>
      {Array.from({ length: ARC_DASHES }, (_, index) => {
        const angle = Math.PI * (1 - (index + 0.5) / ARC_DASHES);
        const [x, y] = [Math.cos(angle), Math.sin(angle)];
        return (
          <path
            key={index}
            d={`M${(100 + 57 * x).toFixed(1)} ${(76 - 57 * y).toFixed(1)}L${(100 + 72 * x).toFixed(1)} ${(76 - 72 * y).toFixed(1)}`}
            strokeWidth="2.6"
            className={index < lit ? "stroke-white" : "stroke-white/40"}
          />
        );
      })}
      <text x="100" y="47" textAnchor="middle" className="fill-white text-[11px] font-semibold max-xl:hidden">
        of open
      </text>
      <text x="100" y="72" textAnchor="middle" className="fill-white font-mono text-[23px]">
        {percent.format(share)}
      </text>
    </svg>
  );
}

function OpenCells({ done, open }: { done: number; open: number }) {
  const total = done + open;
  const cells = Math.min(CELLS, total);
  const filled = total > CELLS ? Math.max(done ? 1 : 0, Math.round((done / total) * CELLS)) : done;
  return (
    <svg viewBox="0 0 204 66" role="img" aria-label={`${done} done today, ${open} still open`}>
      {Array.from({ length: cells }, (_, index) => (
        <rect
          key={index}
          x={(index % 8) * 26}
          y={Math.floor(index / 8) * 37}
          width="20"
          height="29"
          rx="6"
          className={index < filled ? "fill-white" : "fill-white/40"}
        />
      ))}
    </svg>
  );
}

export function HomeTiles({
  counts,
  doneDays,
  oldest,
  now,
  timezone,
}: {
  counts: { pending: number; completedToday: number; overdue: number; dueToday: number };
  doneDays: DayCount[];
  oldest: number | null;
  now: number;
  timezone: string;
}) {
  const change = counts.completedToday - (doneDays.at(-2)?.count ?? 0);
  return (
    <div className="grid gap-5 sm:grid-cols-3 lg:col-span-7">
      <Tile
        tone="emerald"
        icon={CheckmarkCircle02Icon}
        label="Done today"
        value={counts.completedToday}
        detail={change === 0 ? "Same as yesterday" : `${Math.abs(change)} ${change > 0 ? "more" : "fewer"} than yesterday`}
        href={tasksHref({ view: "completed" })}
      >
        <DoneBlocks days={doneDays} />
      </Tile>
      <Tile
        tone="magenta"
        icon={ClockAlertIcon}
        label="Overdue"
        value={counts.overdue}
        detail={oldest === null ? "Nothing is late" : `Oldest from ${pastDay(oldest, now, timezone)}`}
        href={tasksHref({ view: "overdue" })}
      >
        <OverdueArc overdue={counts.overdue} open={counts.pending} />
      </Tile>
      <Tile
        tone="cobalt"
        icon={Layers01Icon}
        label="Still open"
        value={counts.pending}
        detail={counts.dueToday ? `${counts.dueToday} due later today` : "Nothing more due today"}
        href={tasksHref({ view: "all" })}
      >
        <OpenCells done={counts.completedToday} open={counts.pending} />
      </Tile>
    </div>
  );
}
