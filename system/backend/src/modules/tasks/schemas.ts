import { z } from "zod";
import { RECURRENCE_UNITS } from "./recurrence.js";
import { MAX_SUBTASKS } from "./subtasks.js";

export const isoDate = z.coerce.date();
const tagsSchema = z.array(z.string().trim().min(1).max(50)).max(20);
const score = z.number().min(0).max(100);
export const subtaskTitle = z.string().trim().min(1).max(200);
const recurrenceSchema = z
  .object({ unit: z.enum(RECURRENCE_UNITS), interval: z.number().int().min(1).max(365) })
  .nullable();

export const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).nullish(),
  dueAt: isoDate.nullish(),
  estimatedMinutes: z.number().int().positive().max(100_000).nullish(),
  importance: z.number().int().min(1).max(5).optional(),
  categoryId: z.string().uuid().optional(),
  priorityScore: score.optional(),
  tags: tagsSchema.optional(),
  recurrence: recurrenceSchema.optional(),
  subtasks: z.array(subtaskTitle).max(MAX_SUBTASKS).optional(),
});

export const editableFields = createSchema
  .omit({ subtasks: true })
  .partial()
  .extend({ priorityScore: score.nullable().optional(), isCompleted: z.boolean().optional() });

export const updateSchema = editableFields
  .extend({ fromEvaluation: z.boolean().optional() })
  .refine((v) => Object.keys(v).some((key) => key !== "fromEvaluation"), "At least one field is required")
  .refine((v) => !v.fromEvaluation || (v.categoryId !== undefined && v.importance !== undefined), {
    path: ["fromEvaluation"],
    message: "Accepting an evaluation needs its category and importance",
  })
  .refine((v) => !v.fromEvaluation || v.priorityScore === undefined, {
    path: ["priorityScore"],
    message: "The score of an accepted evaluation is recalculated, so leave it out",
  });
