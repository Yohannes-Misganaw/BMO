import { Router } from "express";
import { parseWith } from "../../lib/validate.js";
import { getAuth } from "../../middleware/auth.js";
import { syncSchema } from "./schemas.js";
import type { SyncService } from "./service.js";

export function syncRoutes(service: SyncService): Router {
  const router = Router();
  router.post("/", async (req, res) => {
    const request = parseWith(syncSchema, req.body);
    const { userId, timezone } = getAuth(res);
    res.json(await service.sync(userId, timezone, request));
  });
  return router;
}
