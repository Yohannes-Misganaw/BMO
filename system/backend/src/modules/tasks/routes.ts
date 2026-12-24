import { Router } from "express";
import { z } from "zod";
import { getAuth } from "../../middleware/auth.js";
import { parseWith } from "../../lib/validate.js";
import { RECURRENCE_UNITS } from "./recurrence.js";
import type { TaskService } from "./service.js";
import { MAX_SUBTASKS, type SubtaskService } from "./subtasks.js";

const isoDate = z.coerce.date();
const tagsSchema = z.array(z.string().trim().min(1).max(50)).max(20);
const score = z.number().min(0).max(100);
const subtaskTitle = z.string().trim().min(1).max(200);
const recurrenceSchema = z
  .object({ unit: z.enum(RECURRENCE_UNITS), interval: z.number().int().min(1).max(365) })
  .nullable();

const createSchema = z.object({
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

const updateSchema = createSchema
  .omit({ subtasks: true })
  .partial()
  .extend({
    priorityScore: score.nullable().optional(),
    isCompleted: z.boolean().optional(),
    fromEvaluation: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).some((key) => key !== "fromEvaluation"), "At least one field is required")
  .refine((v) => !v.fromEvaluation || (v.categoryId !== undefined && v.importance !== undefined), {
    path: ["fromEvaluation"],
    message: "Accepting an evaluation needs its category and importance",
  })
  .refine((v) => !v.fromEvaluation || v.priorityScore === undefined, {
    path: ["priorityScore"],
    message: "The score of an accepted evaluation is recalculated, so leave it out",
  });

const booleanString = z.enum(["true", "false"]).transform((v) => v === "true");

const listSchema = z.object({
  view: z.enum(["today", "upcoming", "overdue", "all"]).default("all"),
  categoryId: z.string().uuid().optional(),
  tag: z.string().trim().min(1).max(50).optional(),
  completed: booleanString.optional(),
  minPriority: z.coerce.number().min(0).max(100).optional(),
  dueFrom: isoDate.optional(),
  dueTo: isoDate.optional(),
  q: z.string().trim().min(1).max(200).optional(),
  sort: z.enum(["priority", "due", "created", "title"]).optional(),
  order: z.enum(["asc", "desc"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const idSchema = z.string().uuid();

const subtaskUpdateSchema = z
  .object({ title: subtaskTitle.optional(), isCompleted: z.boolean().optional() })
  .refine((v) => v.title !== undefined || v.isCompleted !== undefined, "Provide a title or completion state");

export function taskRoutes(service: TaskService, subtasks: SubtaskService): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const auth = getAuth(res);
    const filters = parseWith(listSchema, req.query);
    res.json(await service.list(auth.userId, auth.timezone, filters));
  });

  router.post("/", async (req, res) => {
    const body = parseWith(createSchema, req.body);
    res.status(201).json({ task: await service.create(getAuth(res).userId, body) });
  });

  router.get("/:taskId", async (req, res) => {
    res.json({ task: await service.get(getAuth(res).userId, parseWith(idSchema, req.params.taskId)) });
  });

  router.patch("/:taskId", async (req, res) => {
    const body = parseWith(updateSchema, req.body);
    const taskId = parseWith(idSchema, req.params.taskId);
    const auth = getAuth(res);
    res.json(await service.update(auth.userId, taskId, auth.timezone, body));
  });

  router.delete("/:taskId", async (req, res) => {
    await service.remove(getAuth(res).userId, parseWith(idSchema, req.params.taskId));
    res.status(204).end();
  });

  router.post("/:taskId/duplicate", async (req, res) => {
    const taskId = parseWith(idSchema, req.params.taskId);
    res.status(201).json({ task: await service.duplicate(getAuth(res).userId, taskId) });
  });

  router.post("/:taskId/subtasks", async (req, res) => {
    const taskId = parseWith(idSchema, req.params.taskId);
    const { title } = parseWith(z.object({ title: subtaskTitle }), req.body);
    const userId = getAuth(res).userId;
    await subtasks.add(userId, taskId, title);
    res.status(201).json({ task: await service.get(userId, taskId) });
  });

  router.put("/:taskId/subtasks/order", async (req, res) => {
    const taskId = parseWith(idSchema, req.params.taskId);
    const { ids } = parseWith(z.object({ ids: z.array(idSchema).max(MAX_SUBTASKS) }), req.body);
    const userId = getAuth(res).userId;
    await subtasks.reorder(userId, taskId, ids);
    res.json({ task: await service.get(userId, taskId) });
  });

  router.patch("/:taskId/subtasks/:subtaskId", async (req, res) => {
    const taskId = parseWith(idSchema, req.params.taskId);
    const subtaskId = parseWith(idSchema, req.params.subtaskId);
    const body = parseWith(subtaskUpdateSchema, req.body);
    const userId = getAuth(res).userId;
    await subtasks.update(userId, taskId, subtaskId, body);
    res.json({ task: await service.get(userId, taskId) });
  });

  router.delete("/:taskId/subtasks/:subtaskId", async (req, res) => {
    const taskId = parseWith(idSchema, req.params.taskId);
    const subtaskId = parseWith(idSchema, req.params.subtaskId);
    const userId = getAuth(res).userId;
    await subtasks.remove(userId, taskId, subtaskId);
    res.json({ task: await service.get(userId, taskId) });
  });

  return router;
}

export function tagRoutes(service: TaskService): Router {
  const router = Router();
  router.get("/", async (req, res) => {
    const prefix = parseWith(z.string().trim().max(50).optional(), req.query.prefix);
    res.json({ tags: await service.listTags(getAuth(res).userId, prefix || undefined) });
  });
  return router;
}
