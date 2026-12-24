import { z } from "zod";
import { createSchema, editableFields, subtaskTitle } from "../tasks/schemas.js";
import { MAX_SUBTASKS } from "../tasks/subtasks.js";

export const MAX_CHANGES = 100;

const id = z.string().uuid();
const at = z.string().datetime({ offset: true }).transform((v) => new Date(v));
const base = { id, at, taskId: id };
const seen = z.record(z.string().max(32), z.string().max(40)).default({});

export const changeSchema = z.discriminatedUnion("type", [
  z.object({
    ...base,
    type: z.literal("task.create"),
    fields: createSchema.omit({ subtasks: true }),
    steps: z.array(z.object({ id, title: subtaskTitle })).max(MAX_SUBTASKS).default([]),
    interpret: z.string().trim().min(1).max(500).optional(),
  }),
  z
    .object({
      ...base,
      type: z.literal("task.update"),
      fields: editableFields.refine((v) => Object.keys(v).length > 0, "At least one field is required"),
      fromEvaluation: z.boolean().default(false),
      seen,
    })
    .refine((v) => !v.fromEvaluation || (v.fields.categoryId && v.fields.importance && v.fields.priorityScore === undefined), {
      path: ["fromEvaluation"],
      message: "Accepting an evaluation needs its category and importance, without a score",
    }),
  z.object({ ...base, type: z.literal("task.evaluate"), scope: z.enum(["all", "category"]).default("all") }),
  z.object({ ...base, type: z.literal("task.delete"), seen }),
  z.object({ ...base, type: z.literal("step.add"), stepId: id, title: subtaskTitle }),
  z.object({
    ...base,
    type: z.literal("step.update"),
    stepId: id,
    fields: z
      .object({ title: subtaskTitle.optional(), isCompleted: z.boolean().optional() })
      .refine((v) => v.title !== undefined || v.isCompleted !== undefined, "At least one field is required"),
  }),
  z.object({ ...base, type: z.literal("step.delete"), stepId: id }),
  z.object({ ...base, type: z.literal("steps.order"), ids: z.array(id).max(MAX_SUBTASKS) }),
]);
export type Change = z.infer<typeof changeSchema>;

export const syncSchema = z.object({
  clientId: id,
  sentAt: at,
  cursor: z.string().max(200).nullable(),
  changes: z.array(z.looseObject({ id })).max(MAX_CHANGES).default([]),
});
export type SyncRequest = z.infer<typeof syncSchema>;
