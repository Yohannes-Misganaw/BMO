# BMO — AI-Powered Task Prioritization System

Implementation of the system specified in `docs/05_1_…Personal Productivity.docx`.

| Module | Stack | Path | Port |
| --- | --- | --- | --- |
| Backend API | Node.js 22, Express 5, TypeScript, PostgreSQL | `backend/` | 4000 |
| AI service | Python 3.12+, FastAPI, OpenAI API (rule-based fallback) | `ai-service/` | 8100 |
| Web client | Next.js 16, TypeScript, Tailwind CSS | `web/` | 3000 |
| Mobile/desktop | Flutter 3.47 (Android, iOS, Windows, macOS, Linux) | `mobile/` | — |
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

# Phone and desktop app (new terminal)
cd mobile && flutter pub get && flutter run -d linux   # or windows, macos, or a phone
```

Set `OPENAI_API_KEY` for the AI service to use the LLM parser. Without it, or when the OpenAI call
fails, the service parses with deterministic rules and marks the result `"source": "rules"`.
The AI service keeps the last 1,000 usable OpenAI answers in memory for up to a day, so repeating a request later usually
costs nothing (NFR-218).

Full containerized stack (backend + AI service + db): `docker compose --profile full up --build`.

## Deployment

`docker-compose.prod.yml` runs everything on one Docker host. Only the proxy is reachable from outside.

```bash
cd system
cp .env.example .env     # set DOMAIN and the three secrets; add OPENAI_API_KEY and SMTP_URL
docker compose -f docker-compose.prod.yml up -d --build
```

- **HTTPS:** [Caddy](https://caddyserver.com) gets and renews a certificate for `DOMAIN`, which must point at this host
  with ports 80 and 443 open. It accepts TLS 1.2 and 1.3 only. Pages opened over HTTP are redirected; API calls over
  HTTP are refused with 403. `DOMAIN=localhost` works for a trial, with a certificate your browser does not trust.
- **Services:** `proxy`, `web`, `backend` (`BACKEND_COPIES`, 2 by default), `worker`, `ai-service` and `db`. The worker is
  the backend image with the scheduled jobs on; run exactly one. The copies have `BACKGROUND_JOBS=off`. Each copy
  counts failed sign-ins itself, so the proxy sends all account requests from one address to the same copy.
- **Secrets:** the stack does not start without `POSTGRES_PASSWORD`, `JWT_SECRET` and `AI_SERVICE_TOKEN`. Use
  `openssl rand -hex 32`, since the database password becomes part of a URL.
- **First administrator:** `docker compose -f docker-compose.prod.yml exec worker node dist/cli/admin-role.js
  someone@example.com`; see [Administration](#administration-fr-143fr-146).
- **Backup:** `docker compose -f docker-compose.prod.yml exec -T db pg_dump -U taps taps | gzip > taps.sql.gz`.
- **Apps:** build them with `--dart-define=API_URL=https://<DOMAIN>`.

`loadtest/run.sh` starts a separate copy of this stack with 10,000 accounts, one of which has 10,000 tasks, and fails if
search, synchronization or everyday requests are slower than NFR-201, NFR-203, NFR-204 and NFR-216 allow while every
account has a client open. It needs ports 80 and 443 and removes its data afterwards. The *Load test* workflow runs it
on GitHub's four-core machines, which the load generator shares. Requests reuse open connections, as browsers and phones
do. In the first 15 seconds at full load a failed request fails the test, but response times are only printed: newly
started copies answer in up to 0.8 seconds for about six seconds, so deploy at a quiet time.

## Quality gates

| Module | Command |
| --- | --- |
| Backend | `pnpm typecheck && pnpm lint && pnpm test` (needs the db container; test files run in parallel, each worker in its own `taps_test_w<n>` database) |
| AI service | `uv run flake8 && uv run pytest` |
| Web | `pnpm typecheck && pnpm lint && pnpm test && pnpm build` |
| Mobile/desktop | `dart format --set-exit-if-changed lib test integration_test && flutter analyze && flutter test` |

## API overview (`/api`, bearer JWT unless noted)

| Method & path | Purpose | Requirement |
| --- | --- | --- |
| `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh` (public) | Accounts, JWT + rotating refresh token | FR-101, FR-102, NFR-213 |
| `GET /auth/me`, `POST /auth/logout` | Current user, end session | FR-102 |
| `PATCH /auth/me` | Display name, email (needs `password`), time zone, working hours | FR-103 |
| `GET/PUT/DELETE /auth/me/avatar` | Profile picture: raw PNG, JPEG or WebP body, up to 1 MB | FR-103 |
| `POST /auth/password/forgot`, `POST /auth/password/reset` (public) | Email a single-use reset link; set a new password | FR-104 |
| `DELETE /auth/me` | Schedule account deletion; body `{ "password" }` | FR-105 |
| `GET /auth/sessions`, `DELETE /auth/sessions[/:id]` | List / revoke sessions | FR-106 |
| `GET/POST /tasks`, `GET/PATCH/DELETE /tasks/:id` | Task CRUD, views, filters, search, sort | FR-108–FR-112, FR-126–FR-128 |
| `POST /tasks/:id/duplicate` | Duplicate a task (steps reset; a repeating task starts its own series) | FR-113 |
| `POST /tasks/:id/subtasks`, `PATCH/DELETE /tasks/:id/subtasks/:subtaskId` | Add, rename, complete, delete steps (max 100) | FR-115 |
| `PUT /tasks/:id/subtasks/order` | Reorder steps; body `{ "ids": [...] }` must list every step once | FR-115 |
| `GET/POST/PATCH/DELETE /categories` | Default + custom categories | FR-124 |
| `GET /tags?prefix=` | Tag autocomplete | FR-125 |
| `POST /ai/parse` | Natural-language → task suggestion, quota-limited | FR-107, FR-116–FR-118, NFR-218 |
| `POST /ai/evaluate` | Suggest a category and priority for edited task details, without saving anything; shares the `/ai/parse` limit | FR-122 |
| `GET /insights/stats?period=week\|month` | Completions per day, deferrals, completion rate by category, average lead time | FR-133 |
| `GET /insights/weekly-review`, `POST /insights/weekly-review/:id/read` | Latest weekly review; mark it read | FR-121 |
| `GET /data/export?format=json\|csv` | Download every task | FR-141 |
| `POST /data/import/preview`, `POST /data/import` | Check a file, then create its tasks; body `{ "format", "content" }` | FR-142 |
| `GET /dashboard` | Counts (pending, done today, overdue, upcoming), upcoming tasks, latest daily plan | FR-132 |
| `GET/POST /recommendations/daily` | Latest daily plan and whether a new one is due / generate one now | FR-120 |
| `GET/PATCH /preferences` | Daily plan time and focus budget; weekly review day and time; reminder window, limits and channels | FR-120, FR-130 |
| `POST /preferences/notifications/reset` | Reset reminder settings and category overrides to the defaults | FR-130 |
| `PUT/DELETE /preferences/categories/:categoryId` | Per-category window, reminders per task and channels | FR-130 |
| `GET /notifications`, `POST /notifications/read` | Delivered reminders with unread count; mark read | FR-129 |
| `POST /notifications/:id/snooze`, `POST /notifications/:id/dismiss` | Snooze (`15m`, `1h`, `morning` or `until`) or dismiss | FR-131 |
| `POST /sync` | Send changes made on a device and receive everything that changed since the last call | FR-138, FR-139, FR-140 |
| `GET /reminders[?taskId=]` | Upcoming reminders of one task, or of every task (up to 200) | FR-119 |
| `POST /devices`, `DELETE /devices/:token` | Register or remove a push token for the mobile/desktop app | FR-129 |

Administration (`/api/admin`, needs a token from `POST /auth/admin/login`):

| Method & path | Purpose | Requirement |
| --- | --- | --- |
| `POST /auth/admin/login` (public) | Administrator sign-in, 12-hour session | FR-143 |
| `GET /admin/overview` | Active users, uptime, AI calls and estimated cost, service status | FR-144 |
| `GET /admin/errors` | Recent errors, repeats grouped | FR-144 |
| `GET/PATCH /admin/quotas` | Daily AI limits per user, and who is near or at one | FR-145 |
| `GET /admin/users`, `GET /admin/users/:id` | Find an account; its details and history | FR-146 |
| `POST /admin/users/:id/suspend`, `POST /admin/users/:id/lift-suspension` | Block or unblock an account; suspending needs `{ "reason" }` | FR-146 |
| `GET /admin/actions` | Audit log of suspensions and limit changes | FR-146 |

`GET /tasks` query: `view=today|upcoming|overdue|all`, `categoryId`, `tag`, `completed`, `minPriority`,
`dueFrom`, `dueTo`, `q`, `sort=priority|due|created|title`, `order=asc|desc`, `limit`, `offset`.

`PATCH /tasks/:id` with `priorityScore: <0-100>` pins a manual priority; `priorityScore: null` clears the
override and recomputes (FR-123).

### Accounts (FR-103–FR-105)

- Reset links last one hour, work once, and are limited to three an hour per account. The answer is the same whether
  or not the address has an account. Resetting signs out every session.
- Email goes through `SMTP_URL`. Without it, development prints the message to the backend log; production logs an
  error instead of the link.
- Deleting an account signs it out everywhere, stops its reminders and sets its removal date 29 days ahead. An hourly
  job then deletes the user and everything that belongs to it. Until then, `POST /auth/login` answers 403
  `deletion_scheduled`; sending `"restore": true` with the right password cancels the deletion.
- Working hours are optional. When set, reminders are planned where they overlap the delivery window; if they do not
  overlap, the delivery window applies alone.

### Administration (FR-143–FR-146)

Give an existing account the role, then sign in at `/admin/login`:

```bash
cd backend && pnpm run admin someone@example.com            # add --revoke to take it away
docker compose exec backend node dist/cli/admin-role.js someone@example.com
```

- An ordinary sign-in never reaches the admin routes, even for an administrator. The admin routes return account facts
  and counts, never task content.
- A limit set by an administrator applies at once and replaces the one from the environment.
- After 10 rejected passwords for one name or email from one address, or 100 from one address in all, both sign-in
  routes refuse for 15 minutes.
- Suspending signs the user out everywhere and stops their reminders. Administrators cannot be suspended this way.
- Uptime is the share of minutes in the last 30 days in which the backend recorded a heartbeat, counted from the first.
- Cost is estimated from the token counts OpenAI returns and the `OPENAI_*_PRICE_PER_MILLION` settings.
- Error entries keep the route pattern or job and the error message for 30 days. Values the database rejects and the
  affected user or task are left out; the latter appear only in the backend log.

### Export and import (FR-141, FR-142)

An import only creates tasks; it never changes existing ones, so importing the same file twice duplicates its tasks.
Categories are matched by name and created when missing. Records that fail validation are skipped and reported with
their position in the file. A file can hold up to 10,000 tasks.

JSON files must be BMO exports (`{ "format": "bmo-export", "version": 1, "tasks": [...] }`). Exports made before the
app was renamed, marked `taps-export`, still work. CSV files need a header row; only `title` is required and column
order does not matter:

| Column | Value |
| --- | --- |
| `title`, `description` | Text |
| `due_at`, `completed_at`, `created_at` | ISO 8601 with a UTC offset, such as `2027-01-15T17:00:00+03:00` |
| `estimated_minutes` | Whole number |
| `importance` | 1 to 5, default 3 |
| `category` | Category name, default Personal |
| `tags` | Comma separated; write a comma inside a tag as `\,` |
| `priority_score`, `priority_overridden` | 0 to 100; `true` when the score was set by hand |
| `is_completed` | `true` or `false` |
| `repeat_unit`, `repeat_interval` | `day`, `week` or `month`; 1 to 365. Needs `due_at` |
| `series`, `occurrence` | Whole numbers. Rows with the same `series` belong to one repeating task, `occurrence` counts from 0 |
| `steps` | One per line: `[ ]` for open, `[x]` or `[x 2027-01-15T17:00:00Z]` for done; `\n` is a line break inside a step |

Exported cells that a spreadsheet would run as a formula start with an apostrophe, which import removes again.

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

### Weekly review, statistics and priority refresh

- **Weekly review.** Once a week, at the user's chosen day and time (Sunday 18:00 by default), a background job
  stores a review: tasks finished and tasks deferred but still open in the past seven days, what is overdue now, and a
  short summary with suggestions. Each list shows up to 20 tasks next to the full count.
  OpenAI writes the text when a key is set, otherwise rules do. If the AI service is down, the review keeps its
  numbers and task lists without the text. An account gets its first review at the first slot after it was created.
- **Statistics.** Days follow the user's time zone. A category's rate is finished tasks out of those finished or due in
  the period. A task counts as deferred when its due date moves later while it is open.
- **Priority refresh.** Every five minutes the backend re-scores open tasks that were last scored over an hour ago, so
  scores rise as deadlines approach. Scores set by hand are left alone, and re-scoring does not re-plan reminders.
- `POST /ai/evaluate` returns a proposal. To accept it, send its `categoryId` and `importance` to
  `PATCH /tasks/:id` with `"fromEvaluation": true`. That records them as AI values rather than manual overrides and
  recalculates the score.

### Reminders and notifications (FR-119, FR-129–FR-131)

A scheduler in the backend runs every `REMINDER_TICK_MS` (30 s by default) and does three things:

1. **Plans** reminders for open tasks due within the next 14 days that have none yet. The AI service picks the
   times from the deadline, effort, importance and priority score, plus one sentence of advice: OpenAI chooses
   the lead time and the advice (at most 25 words). Without an OpenAI key the AI service uses rules, in this
   order of preference up to the per-task limit (2 by default): a lead time of 1.5× the estimate (at least an
   hour; two hours when there is no estimate) before the deadline, a day before, and, for high-priority tasks
   when the limit is 3 or more, three days before. If the AI service is down or the reminder quota is spent,
   the backend schedules one reminder a day before the deadline, or about a minute from now when the deadline
   is closer than that. Times are moved into the delivery window, earlier if the next window would be after
   the deadline. A re-plan never schedules a reminder within an hour of one already delivered for the task.
2. **Delivers** reminders whose time has come. The message ("“Lab report” is due tomorrow at 5:00 PM." plus
   the advice) is written at delivery, so it stays right when a reminder is deferred or snoozed. Outside the
   delivery window a reminder moves to the next window start, and past the daily limit (every reminder delivered
   today counts, even if dismissed) it waits until tomorrow's window.
3. **Pushes** delivered reminders to registered devices: up to three attempts per cycle with exponential
   backoff, resending only to devices that failed, then again on later cycles, giving up after five.

- Changing a task's due date, category, importance, estimate or priority re-plans it (a database trigger does
  this whichever code path changes the task); a title change does not, since the message is written at
  delivery. Completing a task, or changing its due date, cancels its pending and snoozed reminders.
- Changing the delivery window or reminders per task, globally or for a category, re-plans the affected tasks;
  changing only channels does not. A window can end at `24:00` to cover the rest of the day.
- Category overrides win over the global settings for window, reminders per task and channels.
- Channels: **in-app** is the bell and its unread badge; **browser** shows a system notification while BMO is
  open in a tab; **push** goes to devices registered through `/devices`. A device token belongs to one account;
  registering it from another returns 409, so the app must remove it on sign-out. The backend has no push
  provider configured (`UnconfiguredPushSender`), because Firebase and Apple push need accounts of their own.
  Until one is added, the phone and desktop apps schedule the reminders themselves; see
  [Phone and desktop app](#phone-and-desktop-app-fr-137).
- `GET /notifications` returns 50 at a time with `hasMore`; pass `before=<deliveredAt>` for older ones.

### Synchronization and offline use (FR-138–FR-140)

Clients keep their own copy of the account's tasks, apply edits to it immediately and exchange changes through
`POST /api/sync`. The web app stores the copy in IndexedDB, synchronizes every eight seconds while visible, and
in a production build also opens without a connection, after one visit online, through a service worker
(`web/public/sw.js`). The daily plan and Insights show the last loaded version offline.

```json
{ "clientId": "<uuid kept by the device>", "sentAt": "<device clock>", "cursor": null, "changes": [] }
```

The answer is `{ results, tasks, deleted, categories, user, reset, cursor, hasMore }`. Store `cursor` once
`hasMore` is false and send it next time; `null` returns everything. `reset: true` means the pages up to and
including the one with `hasMore: false` hold the full set, so drop any other task once that last page arrived. A
task may be sent more than once. A request holds at most 100 changes and 1 MB.

Every change has `id` (a new UUID, kept when resending), `at` (when the user made it), `taskId` and `type`:

| `type` | Other fields |
| --- | --- |
| `task.create` | `fields`, `steps: [{ id, title }]`, `interpret` (a sentence to fill in with AI later) |
| `task.update` | `fields`, `seen` (the task's `fieldTimes` when it was edited), `fromEvaluation` |
| `task.evaluate` | `scope`: `all` or `category` |
| `task.delete` | `seen` |
| `step.add`, `step.update`, `step.delete` | `stepId`, with `title` or `fields: { title, isCompleted }` |
| `steps.order` | `ids` |

- Changes are applied in order, and a change that is resent is applied only once (remembered for 60 days).
- Each field is merged separately, so two devices can edit different fields of one task. When both edited the
  same field without seeing the other's value, the later edit wins, using the device clock corrected by `sentAt`.
- `results[].overwritten` lists each replaced value (`kept`, `lost`, `winner`) so the client can tell the user.
- `results[].status`: `applied`; `kept`, a deletion was ignored because the task or step was edited later elsewhere;
  `gone`, the task or step was deleted elsewhere; `rejected`, invalid, with a `message`.
- AI work requested offline is queued on the server (`aiPending` on the task), counts toward the user's daily
  limits and never replaces a field the user has edited since.

### Phone and desktop app (FR-137)

One Flutter code base in `mobile/` with the same features as the web client except administration, which stays
on the web. It follows the synchronization protocol described above, with a SQLite file per account as its local copy.

- **Server address:** `--dart-define=API_URL=https://…` when running or building. The default is
  `http://localhost:4000`, or `http://10.0.2.2:4000` on Android, which is the emulator's name for your computer.
  On a real phone, pass your computer's network address or run `adb reverse tcp:4000 tcp:4000` and pass
  `http://localhost:4000`.
  Use an `https://` address for anything but local development.
- **Session:** tokens are kept in the system's secure storage: Keystore on Android, Keychain on
  iOS and macOS, libsecret on Linux and Credential Manager (which holds the encryption key) on
  Windows. Where that is unavailable the app works, but asks you to sign in again after a restart.
- **Reminders:** the app reads the plan from `GET /reminders` and schedules up to 60 local notifications, so they
  arrive when the app is closed. Changes made on another device are picked up the next time the app is open.
  Linux cannot schedule notifications, so there the app has to be running.
- **Systems:** Android 8, iOS 15, macOS 12, Windows 10 and Ubuntu 22.04, or later. The report asks for iOS 14, which
  this Flutter version no longer supports.
- **Building on Linux** needs `clang cmake ninja-build pkg-config libgtk-3-dev libsecret-1-dev`.
- **Publishing** needs your own signing: an Android upload key (release builds use the debug key until then) and
  an Apple developer team. An unsigned macOS build cannot use the Keychain.

`flutter test integration_test/live_test.dart -d linux` runs the app against a running backend and AI service. It
registers an account, adds a task, edits it offline while another device changes it, restarts, sends the edit and
schedules the account for deletion. It uses the app's own entry in the system keyring, so sign out of BMO on this
computer first.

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
