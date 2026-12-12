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
| `POST /tasks/:id/duplicate` | Duplicate a task | FR-113 |
| `GET/POST/PATCH/DELETE /categories` | Default + custom categories | FR-124 |
| `GET /tags?prefix=` | Tag autocomplete | FR-125 |
| `POST /ai/parse` | Natural-language → task suggestion, quota-limited | FR-107, FR-116–FR-118, NFR-218 |

`GET /tasks` query: `view=today|upcoming|overdue|all`, `categoryId`, `tag`, `completed`, `minPriority`,
`dueFrom`, `dueTo`, `q`, `sort=priority|due|created|title`, `order=asc|desc`, `limit`, `offset`.

`PATCH /tasks/:id` with `priorityScore: <0-100>` pins a manual priority; `priorityScore: null` clears the
override and recomputes (FR-123).
