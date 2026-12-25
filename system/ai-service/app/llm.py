import json
import logging
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from openai import AsyncOpenAI

from .cache import AnswerCache
from .reminders import plan
from .rules import infer_category
from .schemas import (
    EvaluateRequest,
    EvaluateResponse,
    ParsedTask,
    ParseRequest,
    RecommendItem,
    RecommendRequest,
    RecommendResponse,
    ReminderRequest,
    ReminderResponse,
    WeeklyReviewRequest,
    WeeklyReviewResponse,
)
from .usage import add_usage

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """You turn one short task description into structured fields for a to-do app.
Rules:
- title: a concise imperative title without the date, time, or duration phrases.
- due_local: the deadline as a local ISO-8601 datetime "YYYY-MM-DDTHH:MM" in the user's time zone,
  resolved relative to the provided current local time, or null if no deadline is stated.
  If a day is given without a time, use 23:59. If only a time is given, use the next occurrence.
- estimated_minutes: the stated or clearly implied effort in minutes, or null.
- category: exactly one of the provided category names.
- importance: 1 (trivial) to 5 (critical), judged from the wording and stakes.
- tags: short lowercase keywords explicitly marked with # in the text, otherwise an empty list.
- description: extra details beyond the title, or null."""

RESPONSE_SCHEMA = {
    "name": "parsed_task",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["title", "description", "due_local", "estimated_minutes", "category", "importance", "tags"],
        "properties": {
            "title": {"type": "string"},
            "description": {"type": ["string", "null"]},
            "due_local": {"type": ["string", "null"]},
            "estimated_minutes": {"type": ["integer", "null"]},
            "category": {"type": "string"},
            "importance": {"type": "integer"},
            "tags": {"type": "array", "items": {"type": "string"}},
        },
    },
}


RECOMMEND_PROMPT = """You help a student or professional decide what to focus on today.
You receive up to 20 candidate tasks already filtered to those due soon, with priority scores (0-100).
Order them from most to least worth doing today and write exactly one sentence (max 25 words) per task
explaining why, grounded only in the given facts: deadline, importance, estimated effort, category.
Use the same task ids you were given, each exactly once. Do not invent details."""

RECOMMEND_SCHEMA = {
    "name": "daily_focus",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["items"],
        "properties": {
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["id", "rationale"],
                    "properties": {"id": {"type": "string"}, "rationale": {"type": "string"}},
                },
            }
        },
    },
}

MAX_RATIONALE_LENGTH = 300
MAX_SUMMARY_LENGTH = 500
MAX_SUGGESTIONS = 4
MAX_GUIDANCE_LENGTH = 200
MAX_GUIDANCE_WORDS = 25
MAX_HOURS_BEFORE_DUE = 14 * 24

REMINDER_PROMPT = """You plan reminders for one task so the user starts it in time.
You receive the task (deadline, estimated effort in minutes, importance 1-5, priority score 0-100, category),
the current local time, and the user's notification window. Return at most max_reminders reminders, each as
hours_before_due (a positive number) and one short sentence of practical guidance (max 25 words) grounded only
in the given facts, such as how much effort is left or why it matters. Leave enough lead time for the effort.
Never mention the task title, the deadline's day or time, or say today or tomorrow; that part is added for you."""

REMINDER_SCHEMA = {
    "name": "task_reminders",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["reminders"],
        "properties": {
            "reminders": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["hours_before_due", "guidance"],
                    "properties": {"hours_before_due": {"type": "number"}, "guidance": {"type": "string"}},
                },
            }
        },
    },
}


EVALUATE_PROMPT = """You sort one to-do task for its owner.
Pick exactly one of the provided category names and rate importance from 1 (trivial) to 5 (critical), judged only
from the title, description and deadline. Do not invent facts."""

EVALUATE_SCHEMA = {
    "name": "task_evaluation",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["category", "importance"],
        "properties": {"category": {"type": "string"}, "importance": {"type": "integer"}},
    },
}

WEEKLY_PROMPT = """You write a short weekly review for the owner of a to-do list.
You receive counts and task titles for the past seven days (completed, deferred to a later date, overdue) and the open
tasks due in the next seven days. Return a summary of one or two sentences (max 45 words) and one to four suggestions
for the coming week, each one sentence (max 25 words) naming the task it is about. Use only the given facts, be
encouraging but honest, and do not invent details."""

WEEKLY_SCHEMA = {
    "name": "weekly_review",
    "strict": True,
    "schema": {
        "type": "object",
        "additionalProperties": False,
        "required": ["summary", "suggestions"],
        "properties": {
            "summary": {"type": "string"},
            "suggestions": {"type": "array", "items": {"type": "string"}},
        },
    },
}


class OpenAIAssistant:
    def __init__(self, api_key: str, model: str, timeout_seconds: float) -> None:
        self._client = AsyncOpenAI(api_key=api_key, timeout=timeout_seconds, max_retries=1)
        self._model = model
        self._cache = AnswerCache()

    async def _answer[T](
        self, prompt: str, payload: dict, schema: dict, temperature: float, read: Callable[[dict], T | None]
    ) -> T:
        key = self._cache.key(schema["name"], payload)
        saved = self._cache.get(key)
        data = saved if saved is not None else await self._complete(prompt, payload, schema, temperature)
        result = read(data)
        if result is None:
            raise ValueError(f"completion for {schema['name']} was not usable")
        if saved is None:
            self._cache.put(key, data)
        return result

    async def _complete(self, prompt: str, payload: dict, schema: dict, temperature: float) -> dict:
        completion = await self._client.chat.completions.create(
            model=self._model,
            messages=[
                {"role": "system", "content": prompt},
                {"role": "user", "content": json.dumps(payload)},
            ],
            response_format={"type": "json_schema", "json_schema": schema},
            temperature=temperature,
        )
        if completion.usage:
            add_usage(completion.usage.prompt_tokens, completion.usage.completion_tokens)
        content = completion.choices[0].message.content
        if not content:
            raise ValueError("empty completion")
        return json.loads(content)

    async def parse(self, request: ParseRequest) -> ParsedTask:
        tz = ZoneInfo(request.timezone)
        now_local = request.now.astimezone(tz)
        payload = {
            "text": request.text,
            "current_local_time": now_local.strftime("%Y-%m-%dT%H:%M (%A)"),
            "time_zone": request.timezone,
            "categories": request.categories,
        }
        return await self._answer(
            SYSTEM_PROMPT, payload, RESPONSE_SCHEMA, 0, lambda data: to_parsed_task(data, request, tz)
        )

    async def recommend(self, request: RecommendRequest) -> RecommendResponse:
        tz = ZoneInfo(request.timezone)
        now_local = request.now.astimezone(tz)
        payload = {
            "current_local_time": now_local.strftime("%Y-%m-%dT%H:%M (%A)"),
            "tasks": [
                {
                    "id": t.id,
                    "title": t.title,
                    "due_local": t.due_at.astimezone(tz).strftime("%Y-%m-%dT%H:%M (%A)") if t.due_at else None,
                    "estimated_minutes": t.estimated_minutes,
                    "importance_1_to_5": t.importance,
                    "priority_score": t.priority_score,
                    "category": t.category,
                }
                for t in request.tasks
            ],
        }
        return await self._answer(
            RECOMMEND_PROMPT, payload, RECOMMEND_SCHEMA, 0.2, lambda data: to_recommendation(data, request)
        )

    async def reminders(self, request: ReminderRequest) -> ReminderResponse:
        tz = ZoneInfo(request.timezone)
        task = request.task
        payload = {
            "current_local_time": request.now.astimezone(tz).strftime("%Y-%m-%dT%H:%M (%A)"),
            "notification_window": f"{request.window_start:%H:%M}-{request.window_end:%H:%M}",
            "max_reminders": request.max_reminders,
            "task": {
                "title": task.title,
                "due_local": task.due_at.astimezone(tz).strftime("%Y-%m-%dT%H:%M (%A)"),
                "estimated_minutes": task.estimated_minutes,
                "importance_1_to_5": task.importance,
                "priority_score": task.priority_score,
                "category": task.category,
            },
        }
        return await self._answer(
            REMINDER_PROMPT, payload, REMINDER_SCHEMA, 0.2, lambda data: to_reminders(data, request)
        )

    async def evaluate(self, request: EvaluateRequest) -> EvaluateResponse:
        tz = ZoneInfo(request.timezone)
        payload = {
            "title": request.title,
            "description": request.description,
            "due_local": _local(request.due_at, tz),
            "current_local_date": request.now.astimezone(tz).strftime("%Y-%m-%d (%A)"),
            "categories": request.categories,
        }
        return await self._answer(
            EVALUATE_PROMPT, payload, EVALUATE_SCHEMA, 0, lambda data: to_evaluation(data, request)
        )

    async def weekly_review(self, request: WeeklyReviewRequest) -> WeeklyReviewResponse:
        tz = ZoneInfo(request.timezone)
        payload = {
            "current_local_time": _local(request.now, tz),
            "counts": {
                "completed": request.completed_count,
                "deferred": request.deferred_count,
                "overdue": request.overdue_count,
            },
            "completed": request.completed,
            "deferred": request.deferred,
            "overdue": [{"title": t.title, "due_local": _local(t.due_at, tz)} for t in request.overdue],
            "next_seven_days": [
                {
                    "title": t.title,
                    "due_local": _local(t.due_at, tz),
                    "estimated_minutes": t.estimated_minutes,
                    "importance_1_to_5": t.importance,
                }
                for t in request.upcoming
            ],
        }
        return await self._answer(WEEKLY_PROMPT, payload, WEEKLY_SCHEMA, 0.3, to_weekly_review)


def _local(moment: datetime | None, tz: ZoneInfo) -> str | None:
    return moment.astimezone(tz).strftime("%Y-%m-%dT%H:%M (%A)") if moment else None


def shorten(text: str, limit: int = MAX_RATIONALE_LENGTH) -> str:
    if len(text) <= limit:
        return text
    cut = text[: limit - 1]
    if " " in cut:
        cut = cut[: cut.rindex(" ")]
    return cut.rstrip(" ,;:.") + "…"


def to_reminders(data: dict, request: ReminderRequest) -> ReminderResponse | None:
    wanted: list[tuple[timedelta, str | None]] = []
    for raw in data.get("reminders", [])[: request.max_reminders]:
        hours = raw.get("hours_before_due")
        guidance = " ".join(str(raw.get("guidance", "")).split()[:MAX_GUIDANCE_WORDS])
        if not isinstance(hours, (int, float)) or not 0 < hours <= MAX_HOURS_BEFORE_DUE or not guidance:
            return None
        wanted.append((timedelta(hours=hours), shorten(guidance, MAX_GUIDANCE_LENGTH)))
    planned = plan(request, wanted) if wanted else []
    if not planned:
        return None
    return ReminderResponse(reminders=planned, source="openai")


def to_recommendation(data: dict, request: RecommendRequest) -> RecommendResponse | None:
    expected = {t.id for t in request.tasks}
    items: list[RecommendItem] = []
    for raw in data.get("items", []):
        task_id = raw.get("id")
        rationale = " ".join(str(raw.get("rationale", "")).split())
        if task_id not in expected or not rationale or any(i.id == task_id for i in items):
            return None
        items.append(RecommendItem(id=task_id, rationale=shorten(rationale)))
    if len(items) != len(expected):
        return None
    return RecommendResponse(items=items, source="openai")


def to_evaluation(data: dict, request: EvaluateRequest) -> EvaluateResponse:
    by_lower = {c.lower(): c for c in request.categories}
    category = by_lower.get(str(data.get("category", "")).strip().lower())
    if category is None:
        raise ValueError("completion chose an unknown category")
    return EvaluateResponse(
        category=category, importance=max(1, min(5, int(data.get("importance") or 3))), source="openai"
    )


def to_weekly_review(data: dict) -> WeeklyReviewResponse | None:
    summary = " ".join(str(data.get("summary") or "").split())
    suggestions = [" ".join(str(s).split()) for s in data.get("suggestions") or []]
    suggestions = [shorten(s) for s in suggestions if s][:MAX_SUGGESTIONS]
    if not summary or not suggestions:
        return None
    return WeeklyReviewResponse(summary=shorten(summary, MAX_SUMMARY_LENGTH), suggestions=suggestions, source="openai")


def to_parsed_task(data: dict, request: ParseRequest, tz: ZoneInfo) -> ParsedTask:
    due_at = None
    if data.get("due_local"):
        local = datetime.fromisoformat(data["due_local"])
        local = local.replace(tzinfo=tz) if local.tzinfo is None else local
        due_at = local.astimezone(timezone.utc)

    by_lower = {c.lower(): c for c in request.categories}
    category = by_lower.get(str(data.get("category", "")).lower()) or infer_category(
        request.text, request.categories
    )

    minutes = data.get("estimated_minutes")
    title = (data.get("title") or "").strip()[:200] or request.text.strip()[:200]
    return ParsedTask(
        title=title,
        description=(data.get("description") or None),
        due_at=due_at,
        estimated_minutes=minutes if isinstance(minutes, int) and minutes > 0 else None,
        category=category,
        importance=max(1, min(5, int(data.get("importance") or 3))),
        tags=[t.strip().lstrip("#") for t in data.get("tags", []) if t and t.strip()][:20],
        source="openai",
    )
