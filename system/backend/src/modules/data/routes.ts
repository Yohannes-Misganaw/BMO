import express, { Router } from "express";
import { z } from "zod";
import { notFound } from "../../lib/errors.js";
import { parseWith } from "../../lib/validate.js";
import { getAuth } from "../../middleware/auth.js";
import { EXPORT_FORMAT, EXPORT_VERSION, parseImport, toCsv } from "./format.js";
import type { DataService } from "./service.js";

const formatSchema = z.enum(["json", "csv"]);
const importSchema = z.object({ format: formatSchema, content: z.string().min(1, "The file is empty") });

export function dataRoutes(service: DataService): Router {
  const router = Router();
  router.use(express.json({ limit: "20mb" }));

  router.get("/export", async (req, res) => {
    const format = parseWith(formatSchema, req.query.format ?? "json");
    const tasks = await service.export(getAuth(res).userId);
    if (!tasks.length) throw notFound("There are no tasks to export");
    const exportedAt = new Date().toISOString();
    res.attachment(`taps-tasks-${exportedAt.slice(0, 10)}.${format}`);
    if (format === "csv") {
      res.type("text/csv").send(toCsv(tasks));
      return;
    }
    res.json({ format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt, tasks });
  });

  router.post("/import/preview", async (req, res) => {
    const { format, content } = parseWith(importSchema, req.body);
    const { tasks, skipped } = parseImport(format, content);
    res.json({ ...(await service.preview(getAuth(res).userId, tasks)), skipped });
  });

  router.post("/import", async (req, res) => {
    const { format, content } = parseWith(importSchema, req.body);
    const { tasks, skipped } = parseImport(format, content);
    res.status(201).json({ imported: await service.import(getAuth(res).userId, tasks), skipped });
  });

  return router;
}
