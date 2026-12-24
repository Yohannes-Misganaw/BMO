import { type Response, Router } from "express";
import { z } from "zod";
import type { Db } from "../../db/pool.js";
import { parseWith } from "../../lib/validate.js";
import { getAuth } from "../../middleware/auth.js";
import type { AiClient } from "../ai/client.js";
import { type AiQuota, MAX_DAILY_LIMIT } from "../ai/quota.js";
import { listErrors, loadOverview, type TokenPrices } from "./health.js";
import { QuotaAdminService } from "./quotas.js";
import { type Admin, AdminUserService } from "./users.js";

const pageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

const userFilterSchema = pageSchema.extend({
  q: z.string().trim().max(254).optional(),
  status: z.enum(["active", "suspended"]).optional(),
});

const limit = z
  .number()
  .int("Use a whole number")
  .min(0, `Use a number from 0 to ${MAX_DAILY_LIMIT}`)
  .max(MAX_DAILY_LIMIT, `Use a number from 0 to ${MAX_DAILY_LIMIT}`)
  .optional();

const quotaSchema = z
  .strictObject({ parse: limit, recommend: limit, reminders: limit })
  .refine((v) => Object.keys(v).length > 0, "At least one limit is required");

const reason = z.string().trim().min(3, "Give a reason").max(500);
const userIdSchema = z.uuid();

export function adminRoutes(db: Db, ai: AiClient, quota: AiQuota, prices: TokenPrices): Router {
  const router = Router();
  const users = new AdminUserService(db);
  const quotas = new QuotaAdminService(db, quota);
  const admin = (res: Response): Admin => {
    const { userId, username } = getAuth(res);
    return { id: userId, username };
  };

  router.get("/overview", async (_req, res) => {
    res.json(await loadOverview(db, ai, prices));
  });

  router.get("/errors", async (req, res) => {
    const page = parseWith(pageSchema, req.query);
    res.json(await listErrors(db, page.limit, page.offset));
  });

  router.get("/actions", async (req, res) => {
    const page = parseWith(pageSchema, req.query);
    res.json(await users.listActions(page.limit, page.offset));
  });

  router.get("/quotas", async (_req, res) => {
    res.json(await quotas.overview());
  });

  router.patch("/quotas", async (req, res) => {
    await quotas.update(admin(res), parseWith(quotaSchema, req.body));
    res.json(await quotas.overview());
  });

  router.get("/users", async (req, res) => {
    res.json(await users.list(parseWith(userFilterSchema, req.query)));
  });

  router.get("/users/:userId", async (req, res) => {
    res.json(await users.get(parseWith(userIdSchema, req.params.userId)));
  });

  router.post("/users/:userId/suspend", async (req, res) => {
    const userId = parseWith(userIdSchema, req.params.userId);
    const body = parseWith(z.object({ reason }), req.body);
    await users.setSuspended(admin(res), userId, true, body.reason);
    res.json(await users.get(userId));
  });

  router.post("/users/:userId/lift-suspension", async (req, res) => {
    const userId = parseWith(userIdSchema, req.params.userId);
    const body = parseWith(z.object({ reason: reason.optional() }), req.body ?? {});
    await users.setSuspended(admin(res), userId, false, body.reason ?? null);
    res.json(await users.get(userId));
  });

  return router;
}
