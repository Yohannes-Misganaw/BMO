import { Calendar03Icon, CheckmarkCircle02Icon, ClockAlertIcon, Layers01Icon, Sun03Icon } from "@hugeicons/core-free-icons";
import { Icon } from "@/components/icon";
import type { TaskView } from "@/lib/types";

export const VIEWS = [
  { id: "today", label: "Today", icon: Sun03Icon },
  { id: "upcoming", label: "Upcoming", icon: Calendar03Icon },
  { id: "overdue", label: "Overdue", icon: ClockAlertIcon },
  { id: "all", label: "All open", icon: Layers01Icon },
  { id: "completed", label: "Completed", icon: CheckmarkCircle02Icon },
] as const;

export function ViewRail({ view, onChange }: { view: TaskView; onChange: (view: TaskView) => void }) {
  return (
    <nav
      aria-label="Task views"
      className="glass flex justify-between gap-1 rounded-lg px-1.5 py-3 sm:justify-around lg:sticky lg:top-6 lg:w-21 lg:flex-col lg:items-center lg:gap-3.5 lg:py-4"
    >
      {VIEWS.map(({ id, label, icon }) => {
        const active = view === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(id)}
            className={`group flex flex-col items-center gap-1.25 rounded-md text-xs font-semibold ${active ? "text-ink" : "text-ink-2"}`}
          >
            <span className={`grid size-11 place-items-center rounded-full ${active ? "bg-ink text-white" : "group-hover:bg-fill"}`}>
              <Icon icon={icon} size={19} aria-hidden />
            </span>
            {label}
          </button>
        );
      })}
    </nav>
  );
}
