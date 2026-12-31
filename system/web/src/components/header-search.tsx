"use client";

import { Search01Icon } from "@hugeicons/core-free-icons";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { tasksHref, updateTasksUrl } from "@/lib/tasks-url";

export function HeaderSearch() {
  const pathname = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const onTasks = pathname === "/tasks";
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const value = onTasks ? (params.get("q") ?? "") : draft;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (!input.current?.getClientRects().length) return;
      event.preventDefault();
      input.current.focus();
      input.current.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <form
      role="search"
      className="flex min-h-11 w-full items-center gap-2.5 rounded-full border border-control bg-surface pr-2 pl-4 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-cobalt lg:w-62"
      onSubmit={(event) => {
        event.preventDefault();
        if (onTasks || !draft.trim()) return;
        router.push(tasksHref({ view: "all", q: draft.trim() }));
        setDraft("");
      }}
    >
      <Icon icon={Search01Icon} size={16} aria-hidden className="shrink-0" />
      <input
        ref={input}
        type="search"
        aria-label="Search tasks"
        aria-keyshortcuts="Control+K Meta+K"
        placeholder="Search tasks"
        value={value}
        onChange={(event) => (onTasks ? updateTasksUrl({ q: event.target.value }, "replace") : setDraft(event.target.value))}
        className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none"
      />
      <kbd aria-hidden className="hidden rounded-full bg-fill px-2.5 py-1 font-mono text-xs text-ink-2 lg:block">
        Ctrl K
      </kbd>
    </form>
  );
}
