"use client";

import { useId, useState } from "react";

const MAX_SUGGESTIONS = 6;
export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 50;

export const splitTags = (text: string): string[] =>
  text
    .split(",")
    .map((t) => t.trim().replace(/^#/, ""))
    .filter(Boolean);

export function TagInput({ value, onChange, known }: { value: string; onChange: (text: string) => void; known: string[] }) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const cut = value.lastIndexOf(",") + 1;
  const typed = value.slice(cut).trim().replace(/^#/, "").toLowerCase();
  const used = new Set(splitTags(value.slice(0, cut)).map((t) => t.toLowerCase()));
  const matches = known
    .filter((tag) => !used.has(tag.toLowerCase()) && tag.toLowerCase() !== typed && tag.toLowerCase().startsWith(typed))
    .slice(0, MAX_SUGGESTIONS);
  const showing = open && matches.length > 0;

  function choose(tag: string) {
    const before = value.slice(0, cut);
    onChange(`${before}${before ? " " : ""}${tag}, `);
    setActive(-1);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (!showing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (a < 0 && step < 0 ? matches.length - 1 : (a + step + matches.length) % matches.length));
    } else if (event.key === "Enter" && matches[active]) {
      event.preventDefault();
      choose(matches[active]);
    } else if (event.key === "Escape") {
      event.stopPropagation();
      setOpen(false);
    }
  }

  return (
    <div className="relative">
      <input
        role="combobox"
        aria-label="Tags, comma separated"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={listId}
        aria-activedescendant={showing && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
      />
      <ul
        id={listId}
        role="listbox"
        aria-label="Your tags"
        hidden={!showing}
        className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
      >
        {matches.map((tag, index) => (
          <li
            key={tag}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === active}
            onMouseDown={(e) => {
              e.preventDefault();
              choose(tag);
            }}
            className={`cursor-pointer px-3 py-1.5 text-sm ${index === active ? "bg-indigo-50 text-indigo-800" : "text-slate-700 hover:bg-slate-50"}`}
          >
            #{tag}
          </li>
        ))}
      </ul>
    </div>
  );
}
