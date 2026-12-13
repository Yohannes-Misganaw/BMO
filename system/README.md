# TaPS — AI-Powered Task Prioritization System

Implementation of the system specified in `docs/05_1_…Personal Productivity.docx`.

| Module | Stack | Path | Port |
| --- | --- | --- | --- |
| Backend API | Node.js 22, Express 5, TypeScript, PostgreSQL | `backend/` | 4000 |
| AI service | Python 3.12+, FastAPI, OpenAI API (rule-based fallback) | `ai-service/` | 8100 |
| Web client | Next.js 16, TypeScript, Tailwind CSS | `web/` | 3000 |
| Mobile/desktop | Flutter | `mobile/` (not started) | — |
| Database | PostgreSQL 16 (Docker) | `db/` | 55432 on host |

## Local development

Prerequisites: Docker, Node 22 + pnpm, [uv](https://docs.astral.sh/uv/).

```bash
cd system
cp .env.example .env                 # optional; defaults work for local dev
docker compose up -d db              # PostgreSQL with databases taps and taps_test

# AI service
cd ai-service && uv sync
AI_SERVICE_TOKEN=dev-ai-token uv run uvicorn app.main:app --reload --port 8100

# Backend (new terminal) — applies migrations on start
cd backend && pnpm install
DATABASE_URL=postgres://taps:taps_dev_password@127.0.0.1:55432/taps \
JWT_SECRET=dev-jwt-secret-change-me-please-32chars \
AI_SERVICE_TOKEN=dev-ai-token pnpm dev

# Web (new terminal)
cd web && pnpm install && pnpm dev   # http://localhost:3000
```

Set `OPENAI_API_KEY` for the AI service to use the LLM parser. Without it, or when the OpenAI call
fails, the service parses with deterministic rules and marks the result `"source": "rules"`.

Full containerized stack (backend + AI service + db): `docker compose --profile full up --build`.

## Quality gates

| Module | Command |
| --- | --- |
| Backend | `pnpm typecheck && pnpm lint && pnpm test` (needs the db container) |
| AI service | `uv run flake8 && uv run pytest` |
| Web | `pnpm lint && pnpm build` |

## API overview (`/api`, bearer JWT unless noted)

| Method & path | Purpose | Requirement |
| --- | --- | --- |
| `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh` (public) | Accounts, JWT + rotating refresh token | FR-101, FR-102, NFR-213 |
| `GET /auth/me`, `POST /auth/logout` | Current user, end session | FR-102 |
| `GET /auth/sessions`, `DELETE /auth/sessions[/:id]` | List / revoke sessions | FR-106 |
| `GET/POST /tasks`, `GET/PATCH/DELETE /tasks/:id` | Task CRUD, views, filters, search, sort | FR-108–FR-112, FR-126–FR-128 |
| `POST /tasks/:id/duplicate` | Duplicate a task (steps reset; a repeating task starts its own series) | FR-113 |
| `POST /tasks/:id/subtasks`, `PATCH/DELETE /tasks/:id/subtasks/:subtaskId` | Add, rename, complete, delete steps (max 100) | FR-115 |
| `PUT /tasks/:id/subtasks/order` | Reorder steps; body `{ "ids": [...] }` must list every step once | FR-115 |
| `GET/POST/PATCH/DELETE /categories` | Default + custom categories | FR-124 |
| `GET /tags?prefix=` | Tag autocomplete | FR-125 |
| `POST /ai/parse` | Natural-language → task suggestion, quota-limited | FR-107, FR-116–FR-118, NFR-218 |
| `GET /dashboard` | Counts (pending, done today, overdue, upcoming), upcoming tasks, latest daily plan | FR-132 |
| `GET/POST /recommendations/daily` | Latest daily plan and whether a new one is due / generate one now | FR-120 |
| `GET/PATCH /preferences` | Daily plan time (`HH:MM`, local) and focus budget in minutes (15–1440) | FR-120 |

`GET /tasks` query: `view=today|upcoming|overdue|all`, `categoryId`, `tag`, `completed`, `minPriority`,
`dueFrom`, `dueTo`, `q`, `sort=priority|due|created|title`, `order=asc|desc`, `limit`, `offset`.

`PATCH /tasks/:id` with `priorityScore: <0-100>` pins a manual priority; `priorityScore: null` clears the
override and recomputes (FR-123).

### Daily recommendation (FR-120)

The plan picks up to five open tasks due within seven days (overdue included), ranked by priority score then
due date, that fit the user's focus budget. A task with no estimate counts as 30 minutes, and the top task is
always included even if it alone exceeds the budget. The AI service orders them and writes a one-line reason
for each, using the OpenAI API or, without a key, rule-based wording.

- A new plan is due once the user's daily plan time has passed since the last one; the web client generates
  it when the dashboard opens, and **Refresh** generates one on demand.
- Plans draw on their own daily quota (`AI_DAILY_RECOMMENDATION_QUOTA`), separate from natural-language
  entry. Every plan the AI service answers counts, including rule-based ones when no OpenAI key is set or
  OpenAI fails. If the AI service is down, answers badly, or the quota is spent, the plan falls back to
  priority order without reasons and says why; failed calls are not counted.
- "Upcoming" on the dashboard uses the same window as the Upcoming view: tomorrow through seven days out, in
  the user's time zone.
- A stored plan shows each task's current state, and tasks deleted since are left out.

### Recurring tasks (FR-114)

Send `recurrence: { "unit": "day" | "week" | "month", "interval": 1-365 }` on create or update; `null` stops
repeating. A repeating task needs a due date. Completing one (`PATCH { "isCompleted": true }`) returns
`{ task, nextOccurrence }`: the next occurrence keeps title, category, tags, importance and estimate, and its
steps start unchecked.

- Dates are computed in the user's time zone from the series anchor, so a 09:00 task stays at 09:00 across
  daylight-saving changes and "monthly on the 31st" gives Feb 28 then Mar 31 rather than drifting.
- Completing an overdue occurrence schedules the first occurrence after now instead of another overdue one.
- Reopening and completing again does not create a second occurrence.
- Moving the due date re-anchors the series at the new date.
