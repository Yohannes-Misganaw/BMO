# TaPS AI service

Reads tasks written in plain language, scores priorities, and writes daily plans, reminders and weekly reviews. Python
3.12 and FastAPI. Only the backend calls it, and it is the only module that holds the OpenAI key (NFR-214).

## Setup

```bash
uv sync
AI_SERVICE_TOKEN=dev-ai-token uv run uvicorn app.main:app --reload --port 8100
```

| Variable | Meaning |
| --- | --- |
| `AI_SERVICE_TOKEN` | Secret shared with the backend. Defaults to `dev-ai-token` for local work; always set it elsewhere |
| `OPENAI_API_KEY` | Without it every answer comes from rules |
| `OPENAI_MODEL` | `gpt-4o-mini` by default |

## API

The `/v1` endpoints need the `x-internal-token` header; `/health` and the documentation pages do not. `/docs` shows the exact shapes.

| Endpoint | Purpose |
| --- | --- |
| `POST /v1/parse` | A sentence to a structured task |
| `POST /v1/evaluate` | Category and importance for an existing task |
| `POST /v1/priority`, `POST /v1/priority/batch` | Priority scores, calculated without OpenAI |
| `POST /v1/recommend` | Order of, and one reason for, today's tasks |
| `POST /v1/reminders` | Reminder times and advice for one task |
| `POST /v1/weekly-review` | Summary and suggestions |

When OpenAI fails or its answer is unusable, the service answers with rules and says so in `source`. Token use is
reported in the `x-openai-usage` header. Usable answers are cached in memory (`app/cache.py`) for up to a day: the
last 1,000, until a restart.

## Checks

`uv run flake8 && uv run pytest`
