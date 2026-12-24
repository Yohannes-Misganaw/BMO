# TaPS backend

The HTTP API, the scheduled jobs and the only module that talks to PostgreSQL (14 or later). Node.js 22, Express 5 and
TypeScript.

## Setup

```bash
# from system/
docker compose up -d db
cd backend && pnpm install
DATABASE_URL=postgres://taps:taps_dev_password@127.0.0.1:55432/taps \
JWT_SECRET=dev-jwt-secret-change-me-please-32chars AI_SERVICE_TOKEN=dev-ai-token pnpm dev
```

The features that use AI also need [the AI service](../ai-service/README.md#setup) on port 8100.

Migrations in `migrations/` run on start, or with `pnpm migrate`.

## Environment

Required: `DATABASE_URL`, `JWT_SECRET` (32 characters or more) and `AI_SERVICE_TOKEN`. The rest have defaults, listed in
`src/config.ts` and explained in [`.env.example`](../.env.example). `BACKGROUND_JOBS=off` runs only the API; exactly one
process should keep the jobs on.

## Structure

- `src/modules/<name>/` one folder per area, most with `routes.ts` for HTTP and validation, and other files
  for the rules.
- `src/modules/ai/client.ts` the only caller of the AI service.
- `src/db/` the connection pool, transactions and migrations. `src/lib/` and `src/middleware/` shared helpers.

## Checks

`pnpm typecheck && pnpm lint && pnpm test`. The tests need the `db` container.

The endpoints are listed in [the main README](../README.md#api-overview-api-bearer-jwt-unless-noted).
