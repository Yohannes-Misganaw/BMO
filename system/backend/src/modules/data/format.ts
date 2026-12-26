import { parse as parseCsv } from "csv-parse/sync";
import { z } from "zod";
import { badRequest } from "../../lib/errors.js";
import { RECURRENCE_UNITS } from "../tasks/recurrence.js";
import type { TaskDto } from "../tasks/service.js";
import { MAX_SUBTASKS } from "../tasks/subtasks.js";

export const EXPORT_FORMAT = "bmo-export";
const FORMER_EXPORT_FORMAT = "taps-export";
export const EXPORT_VERSION = 1;
export const MAX_IMPORT_RECORDS = 10_000;

export const CSV_COLUMNS = [
  "title",
  "description",
  "due_at",
  "estimated_minutes",
  "importance",
  "category",
  "tags",
  "priority_score",
  "priority_overridden",
  "is_completed",
  "completed_at",
  "repeat_unit",
  "repeat_interval",
  "series",
  "occurrence",
  "steps",
  "created_at",
] as const;

type CsvColumn = (typeof CSV_COLUMNS)[number];

export type ExportedTask = {
  title: string;
  description: string | null;
  dueAt: string | null;
  estimatedMinutes: number | null;
  importance: number;
  category: string;
  tags: string[];
  priorityScore: number;
  priorityOverridden: boolean;
  isCompleted: boolean;
  completedAt: string | null;
  recurrence: { unit: (typeof RECURRENCE_UNITS)[number]; interval: number } | null;
  series: { key: number; occurrence: number } | null;
  subtasks: { title: string; isCompleted: boolean; completedAt: string | null }[];
  createdAt: string;
};

const timestamp = z.iso.datetime({ offset: true, error: "Use an ISO 8601 date and time with a UTC offset" });

const text = z.string().refine((value) => !value.includes("\0"), "Contains characters that cannot be stored");

const importedTaskSchema = z
  .object({
    title: text.trim().min(1, "A title is required").max(200),
    description: text.max(5000).nullish(),
    dueAt: timestamp.nullish(),
    estimatedMinutes: z.number().int().positive().max(100_000).nullish(),
    importance: z.number().int().min(1).max(5).nullish(),
    category: text.trim().min(1).max(50).nullish(),
    tags: z.array(text.trim().min(1).max(50)).max(20).nullish(),
    priorityScore: z.number().min(0).max(100).nullish(),
    priorityOverridden: z.boolean().nullish(),
    isCompleted: z.boolean().nullish(),
    completedAt: timestamp.nullish(),
    recurrence: z.object({ unit: z.enum(RECURRENCE_UNITS), interval: z.number().int().min(1).max(365) }).nullish(),
    series: z.object({ key: z.number().int().positive(), occurrence: z.number().int().min(0).max(1_000_000) }).nullish(),
    subtasks: z
      .array(
        z.object({
          title: text.trim().min(1).max(200),
          isCompleted: z.boolean().nullish(),
          completedAt: timestamp.nullish(),
        }),
      )
      .max(MAX_SUBTASKS)
      .nullish(),
    createdAt: timestamp.nullish(),
  })
  .refine((t) => !t.recurrence || t.dueAt, { path: ["dueAt"], message: "A repeating task needs a due date" })
  .refine((t) => !t.priorityOverridden || typeof t.priorityScore === "number", {
    path: ["priorityScore"],
    message: "A manual priority needs a score",
  });

export type ImportedTask = z.infer<typeof importedTaskSchema>;
export type SkippedRecord = { record: number; title: string | null; reason: string };
export type ParsedImport = { tasks: ImportedTask[]; skipped: SkippedRecord[] };

export function toExportedTask(task: TaskDto, seriesKey: number | null): ExportedTask {
  return {
    title: task.title,
    description: task.description,
    dueAt: task.dueAt,
    estimatedMinutes: task.estimatedMinutes,
    importance: task.importance,
    category: task.categoryName,
    tags: task.tags,
    priorityScore: task.priorityScore,
    priorityOverridden: task.priorityOverridden,
    isCompleted: task.isCompleted,
    completedAt: task.completedAt,
    recurrence: task.recurrence,
    series: seriesKey === null ? null : { key: seriesKey, occurrence: task.occurrenceIndex },
    subtasks: task.subtasks.map(({ title, isCompleted, completedAt }) => ({ title, isCompleted, completedAt })),
    createdAt: task.createdAt,
  };
}

const SPREADSHEET_TRIGGER = /^['=+\-@\t\r]/;

function csvCell(value: string | number | boolean | null): string {
  const text = value === null ? "" : String(value);
  const guarded = typeof value === "string" && SPREADSHEET_TRIGGER.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
}

const unguard = (text: string) => (text.startsWith("'") && SPREADSHEET_TRIGGER.test(text.slice(1)) ? text.slice(1) : text);

const escapeTag = (name: string) => name.replace(/[\\,]/g, "\\$&");

const splitTags = (cell: string) =>
  (cell.match(/(?:\\[\\,]|[^,])+/g) ?? []).map((tag) => tag.replace(/\\([\\,])/g, "$1").trim()).filter(Boolean);

function stepLine(step: ExportedTask["subtasks"][number]): string {
  const mark = step.isCompleted ? (step.completedAt ? `x ${step.completedAt}` : "x") : " ";
  const title = step.title.replaceAll("\\", "\\\\").replaceAll("\r", "\\r").replaceAll("\n", "\\n");
  return `[${mark}] ${title}`;
}

export function toCsv(tasks: ExportedTask[]): string {
  const rows = tasks.map((task) => {
    const cells: Record<CsvColumn, string | number | boolean | null> = {
      title: task.title,
      description: task.description,
      due_at: task.dueAt,
      estimated_minutes: task.estimatedMinutes,
      importance: task.importance,
      category: task.category,
      tags: task.tags.map(escapeTag).join(", "),
      priority_score: task.priorityScore,
      priority_overridden: task.priorityOverridden,
      is_completed: task.isCompleted,
      completed_at: task.completedAt,
      repeat_unit: task.recurrence?.unit ?? null,
      repeat_interval: task.recurrence?.interval ?? null,
      series: task.series?.key ?? null,
      occurrence: task.series?.occurrence ?? null,
      steps: task.subtasks.map(stepLine).join("\n"),
      created_at: task.createdAt,
    };
    return CSV_COLUMNS.map((column) => csvCell(cells[column])).join(",");
  });
  return `${[CSV_COLUMNS.join(","), ...rows].join("\r\n")}\r\n`;
}

const optionalNumber = (text: string) => (text === "" ? null : Number(text));

function optionalBoolean(text: string): boolean | string | null {
  if (text === "") return null;
  const lower = text.toLowerCase();
  if (["true", "yes", "1"].includes(lower)) return true;
  if (["false", "no", "0"].includes(lower)) return false;
  return text;
}

const STEP_ESCAPES: Record<string, string> = { "\\\\": "\\", "\\n": "\n", "\\r": "\r" };

function parseStep(line: string): { title: string; isCompleted: boolean; completedAt: string | null } {
  const match = /^\[(?: |(x)(?: (\S+))?)\] ?(.*)$/i.exec(line.trim());
  if (!match) return { title: line, isCompleted: false, completedAt: null };
  return {
    title: match[3]!.replace(/\\[\\nr]/g, (escape) => STEP_ESCAPES[escape]!),
    isCompleted: match[1] !== undefined,
    completedAt: match[2] ?? null,
  };
}

function fromCsvRow(row: Partial<Record<CsvColumn, string>>): Record<string, unknown> {
  const raw = (column: CsvColumn) => unguard(row[column] ?? "");
  const cell = (column: CsvColumn) => raw(column).trim();
  const unit = cell("repeat_unit").toLowerCase();
  return {
    title: cell("title"),
    description: raw("description") || null,
    dueAt: cell("due_at") || null,
    estimatedMinutes: optionalNumber(cell("estimated_minutes")),
    importance: optionalNumber(cell("importance")),
    category: cell("category") || null,
    tags: splitTags(cell("tags")),
    priorityScore: optionalNumber(cell("priority_score")),
    priorityOverridden: optionalBoolean(cell("priority_overridden")),
    isCompleted: optionalBoolean(cell("is_completed")),
    completedAt: cell("completed_at") || null,
    recurrence: unit ? { unit, interval: optionalNumber(cell("repeat_interval")) ?? 1 } : null,
    series: cell("series") ? { key: Number(cell("series")), occurrence: optionalNumber(cell("occurrence")) ?? 0 } : null,
    subtasks: cell("steps").split(/\r?\n/).filter((line) => line.trim()).map(parseStep),
    createdAt: cell("created_at") || null,
  };
}

function readJson(content: string): unknown[] {
  let body: unknown;
  try {
    body = JSON.parse(content.replace(/^\uFEFF/, ""));
  } catch {
    throw badRequest("This file is not valid JSON");
  }
  const envelope = z.object({ format: z.enum([EXPORT_FORMAT, FORMER_EXPORT_FORMAT]), version: z.number(), tasks: z.array(z.unknown()) }).safeParse(body);
  if (!envelope.success) throw badRequest("This JSON file is not a BMO export");
  if (envelope.data.version > EXPORT_VERSION) throw badRequest("This file was exported by a newer version of BMO");
  return envelope.data.tasks;
}

function readCsv(content: string): unknown[] {
  let rows: Record<string, string>[];
  let header: string[] = [];
  try {
    rows = parseCsv(content, {
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
      columns: (names: string[]) => {
        header = names.map((name) => name.trim().toLowerCase());
        return header;
      },
    }) as Record<string, string>[];
  } catch (error) {
    throw badRequest(`This file is not valid CSV: ${(error as Error).message}`);
  }
  if (!header.includes("title")) throw badRequest('This CSV file has no "title" column');
  return rows.map(fromCsvRow);
}

export function parseImport(format: "json" | "csv", content: string): ParsedImport {
  const records = format === "json" ? readJson(content) : readCsv(content);
  if (!records.length) throw badRequest("This file has no tasks in it");
  if (records.length > MAX_IMPORT_RECORDS) {
    throw badRequest(`A file can hold at most ${MAX_IMPORT_RECORDS} tasks; this one has ${records.length}`);
  }
  const tasks: ImportedTask[] = [];
  const skipped: SkippedRecord[] = [];
  records.forEach((record, index) => {
    const parsed = importedTaskSchema.safeParse(record);
    if (parsed.success) {
      tasks.push(parsed.data);
      return;
    }
    const title = (record as { title?: unknown } | null)?.title;
    skipped.push({
      record: index + 1,
      title: typeof title === "string" && title ? title.slice(0, 200) : null,
      reason: parsed.error.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)).join("; "),
    });
  });
  return { tasks, skipped };
}
