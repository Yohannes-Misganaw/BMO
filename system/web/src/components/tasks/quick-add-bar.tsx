import { SparklesIcon } from "@hugeicons/core-free-icons";
import { Icon } from "@/components/icon";
import { linkClass, primaryButton, secondaryButton } from "@/components/ui";
import type { TaskEntry } from "./use-task-entry";

export function QuickAddBar({ entry }: { entry: TaskEntry }) {
  return (
    <section aria-label="Add a task" className="flex flex-col gap-2.5">
      <form
        className="flex items-center gap-2 rounded-full border border-control bg-surface p-1.5 pl-4 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-cobalt sm:pl-5"
        onSubmit={(event) => {
          event.preventDefault();
          void entry.read(entry.text);
        }}
      >
        <Icon icon={SparklesIcon} size={17} aria-hidden className="shrink-0" />
        <input
          aria-label="Describe a task"
          value={entry.text}
          readOnly={entry.busy}
          onChange={(event) => entry.type(event.target.value)}
          maxLength={500}
          placeholder="Submit the assignment Friday 5pm, about 3 hours"
          className="min-w-0 flex-1 bg-transparent py-2 pl-1 text-ellipsis outline-none"
        />
        <button type="submit" disabled={entry.busy || !entry.text.trim()} className={primaryButton}>
          {entry.busy ? "Reading…" : "Add"}
        </button>
      </form>
      {entry.offerQueue ? (
        <div role="alert" className="rounded-md bg-amber-soft px-5 py-4">
          <p>
            {entry.online ? "The AI service is not available right now." : "You are offline, so AI cannot read this yet."} BMO can save it as
            written and fill in the date, category and priority later.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={primaryButton} onClick={() => void entry.saveForLater()}>
              Save as written
            </button>
            <button type="button" className={secondaryButton} onClick={() => entry.openForm(entry.text.trim())}>
              Fill in the details myself
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={entry.busy}
          onClick={() => entry.openForm("")}
          className={`self-start px-1 text-sm disabled:opacity-50 ${linkClass}`}
        >
          Or fill in the form
        </button>
      )}
    </section>
  );
}
