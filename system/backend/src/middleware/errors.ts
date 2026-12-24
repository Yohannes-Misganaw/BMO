import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import { HttpError } from "../lib/errors.js";
import { reportError } from "../lib/report-error.js";

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: "not_found", message: "Route not found" } });
};

const MOUNT = /^\/(?:api\/)?[a-z-]+/;

function routeOf(req: Request): string {
  const route = req.route as { path?: unknown } | undefined;
  const pattern = typeof route?.path === "string" && route.path !== "/" ? route.path : "";
  return `${MOUNT.exec(req.originalUrl)?.[0] ?? ""}${pattern}`.slice(0, 80);
}

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } });
    return;
  }
  if (error?.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "bad_request", message: "Malformed JSON body" } });
    return;
  }
  if (error?.type === "entity.too.large") {
    res.status(413).json({ error: { code: "payload_too_large", message: "The request is too large" } });
    return;
  }
  reportError(`${req.method} ${routeOf(req)}`, error);
  res.status(500).json({ error: { code: "internal_error", message: "Internal server error" } });
};
