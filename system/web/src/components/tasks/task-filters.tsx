"use client";

import { useState } from "react";
import { LabeledInput, smallGhostButton } from "@/components/ui";
import { type Filters, NO_FILTERS, type PriorityLevel, type SortKey } from "@/lib/local/views";
import type { Category } from "@/lib/types";

const SORTS: { value: string; label: string; sort: SortKey | ""; descending: boolean }[] = [
  { value: "", label: "Best match", sort: "", descending: false },
  { value: "priority-desc", label: "Highest priority", sort: "priority", descending: true },
  { value: "priority-asc", label: "Lowest priority", sort: "priority", descending: false },
  { value: "due-asc", label: "Due soonest", sort: "due", descending: false },
  { value: "due-desc", label: "Due latest", sort: "due", descending: true },
  { value: "created-desc", label: "Newest", sort: "created", descending: true },
  { value: "created-asc", label: "Oldest", sort: "created", descending: false },
  { value: "title-asc", label: "Title A to Z", sort: "title", descending: false },
  { value: "title-desc", label: "Title Z to A", sort: "title", descending: true },
];

const pill =
  "flex min-h-8 min-w-0 items-center gap-1 rounded-full border border-control bg-surface pl-3.5 text-sm font-semibold focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-cobalt";
const pillSelect = "min-h-8 min-w-0 rounded-r-full bg-transparent pr-2 outline-none";

function Pill({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className={pill}>
      <span className="shrink-0 text-ink-2">{label}:</span>
      {children}
    </label>
  );
}

export function TaskFilters({
  filters,
  categories,
  tags,
  onChange,
}: {
  filters: Filters;
  categories: Category[];
  tags: string[];
  onChange: (filters: Filters) => void;
}) {
  const set = (change: Partial<Filters>) => onChange({ ...filters, ...change });
  const sortValue = filters.sort ? `${filters.sort}-${filters.descending ? "desc" : "asc"}` : "";
  const [datesOpen, setDatesOpen] = useState(Boolean(filters.dueFrom || filters.dueTo));
  const changed = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);
  const dates = [filters.dueFrom && `from ${filters.dueFrom}`, filters.dueTo && `until ${filters.dueTo}`].filter(Boolean).join(" ");

  return (
    <div role="group" aria-label="Filter and sort" className="flex flex-wrap items-center gap-2">
      <Pill label="Category">
        <select value={filters.categoryId} onChange={(e) => set({ categoryId: e.target.value })} className={pillSelect}>
          <option value="">Any</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Pill>
      <Pill label="Tag">
        <select value={filters.tag} onChange={(e) => set({ tag: e.target.value })} className={`${pillSelect} max-w-40`}>
          <option value="">Any</option>
          {tags.map((tag) => (
            <option key={tag} value={tag}>
              #{tag}
            </option>
          ))}
        </select>
      </Pill>
      <Pill label="Priority">
        <select
          value={filters.priority}
          onChange={(e) => set({ priority: e.target.value as PriorityLevel | "" })}
          className={pillSelect}
        >
          <option value="">Any</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </Pill>
      <button type="button" aria-expanded={datesOpen} onClick={() => setDatesOpen((v) => !v)} className={`${pill} pr-3.5`}>
        <span className="text-ink-2">Due:</span> {dates || "Any day"}
      </button>
      <Pill label="Sort">
        <select
          value={sortValue}
          onChange={(e) => {
            const { sort, descending } = SORTS.find((s) => s.value === e.target.value)!;
            set({ sort, descending });
          }}
          className={pillSelect}
        >
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </Pill>
      {changed && (
        <button
          type="button"
          onClick={() => {
            onChange(NO_FILTERS);
            setDatesOpen(false);
          }}
          className={smallGhostButton}
        >
          Clear
        </button>
      )}
      {datesOpen && (
        <div className="flex w-full flex-wrap gap-3">
          <LabeledInput
            label="Due from"
            type="date"
            value={filters.dueFrom}
            max={filters.dueTo || undefined}
            onChange={(e) => set({ dueFrom: e.target.value })}
          />
          <LabeledInput
            label="Due until"
            type="date"
            value={filters.dueTo}
            min={filters.dueFrom || undefined}
            onChange={(e) => set({ dueTo: e.target.value })}
          />
        </div>
      )}
    </div>
  );
}
