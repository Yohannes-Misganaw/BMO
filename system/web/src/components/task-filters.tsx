"use client";

import { inputClass, secondaryButton } from "@/components/ui";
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

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm text-slate-600">
      <span className="mb-1 block text-xs font-medium">{label}</span>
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
  return (
    <div className="mt-3 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <Labeled label="Category">
        <select value={filters.categoryId} onChange={(e) => set({ categoryId: e.target.value })} className={inputClass}>
          <option value="">Any</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Labeled>
      <Labeled label="Tag">
        <select value={filters.tag} onChange={(e) => set({ tag: e.target.value })} className={`${inputClass} max-w-40`}>
          <option value="">Any</option>
          {tags.map((tag) => (
            <option key={tag} value={tag}>
              #{tag}
            </option>
          ))}
        </select>
      </Labeled>
      <Labeled label="Priority">
        <select
          value={filters.priority}
          onChange={(e) => set({ priority: e.target.value as PriorityLevel | "" })}
          className={inputClass}
        >
          <option value="">Any</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </Labeled>
      <Labeled label="Due from">
        <input
          type="date"
          value={filters.dueFrom}
          max={filters.dueTo || undefined}
          onChange={(e) => set({ dueFrom: e.target.value })}
          className={inputClass}
        />
      </Labeled>
      <Labeled label="Due until">
        <input
          type="date"
          value={filters.dueTo}
          min={filters.dueFrom || undefined}
          onChange={(e) => set({ dueTo: e.target.value })}
          className={inputClass}
        />
      </Labeled>
      <Labeled label="Sort by">
        <select
          value={sortValue}
          onChange={(e) => {
            const { sort, descending } = SORTS.find((s) => s.value === e.target.value)!;
            set({ sort, descending });
          }}
          className={inputClass}
        >
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </Labeled>
      <button type="button" onClick={() => onChange(NO_FILTERS)} className={secondaryButton}>
        Clear
      </button>
    </div>
  );
}
