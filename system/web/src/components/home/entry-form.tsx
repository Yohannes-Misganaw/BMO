"use client";

import { ArrowUp02Icon } from "@hugeicons/core-free-icons";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { largeButton, solidIconButton, suggestionButton } from "@/components/ui";
import { handOverEntry } from "@/lib/entry";
import { tasksHref } from "@/lib/tasks-url";

const EXAMPLES = ["Read chapter 4 by Sunday evening", "Gym on Monday at 6pm", "Pay the rent on the 1st, 10 minutes"];

export function EntryForm({ userId, first = false }: { userId: string; first?: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);

  function leave(how: "read" | "form") {
    handOverEntry({ userId, text: how === "read" ? text.trim() : "", how });
    router.push(tasksHref({}));
  }

  const examples = (
    <div role="group" aria-label="Examples" className="flex flex-wrap justify-center gap-2">
      {EXAMPLES.map((example) => (
        <button
          key={example}
          type="button"
          className={suggestionButton}
          onClick={() => {
            setText(example);
            input.current?.focus();
          }}
        >
          {example}
        </button>
      ))}
    </div>
  );

  return (
    <div className={`flex w-full flex-1 flex-col items-center gap-3 ${first ? "max-w-170" : ""}`}>
      {!first && examples}
      <form
        className={`flex w-full items-center gap-2 rounded-full border bg-surface p-1.5 pl-5 text-left text-ink focus-within:outline-2 focus-within:outline-offset-2 ${
          first ? "border-control shadow-panel focus-within:outline-cobalt sm:p-2 sm:pl-6.5" : "mt-auto border-transparent focus-within:outline-white"
        }`}
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) leave("read");
        }}
      >
        <input
          ref={input}
          aria-label="Describe a task"
          value={text}
          maxLength={500}
          onChange={(event) => setText(event.target.value)}
          placeholder={first ? "Describe your first task" : "Type a task"}
          className={`min-w-0 flex-1 bg-transparent py-2 outline-none ${first ? "text-lg" : ""}`}
        />
        {first ? (
          <button type="submit" disabled={!text.trim()} className={largeButton}>
            Add
          </button>
        ) : (
          <button type="submit" aria-label="Add" disabled={!text.trim()} className={solidIconButton}>
            <Icon icon={ArrowUp02Icon} size={18} aria-hidden />
          </button>
        )}
      </form>
      {first && examples}
      <button
        type="button"
        onClick={() => leave("form")}
        className={`text-sm font-semibold underline underline-offset-2 ${first ? "" : "rounded-full bg-surface/90 px-3 py-1 text-ink"}`}
      >
        Or fill in the form
      </button>
    </div>
  );
}
