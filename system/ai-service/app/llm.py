import json
import logging
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from openai import AsyncOpenAI

from .rules import infer_category
from .schemas import ParsedTask, ParseRequest, RecommendItem, RecommendRequest, RecommendResponse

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


class OpenAIAssistant:
    def __init__(self, api_key: str, model: str, timeout_seconds: float) -> None:
        self._client = AsyncOpenAI(api_key=api_key, timeout=timeout_seconds, max_retries=1)
        self._model = model

    async def parse(self, request: ParseRequest) -> ParsedTask:
        tz = ZoneInfo(request.timezone)
        now_local = request.now.astimezone(tz)
        user_message = json.dumps(
            {
                "text": request.text,
                "current_local_time": now_local.strftime("%Y-%m-%dT%H:%M (%A)"),
                "time_zone": request.timezone,
                "categories": request.categories,
            }
        )
        completion = await self._client.chat.completions.create(
            model=self._model,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_message},
            ],
            response_format={"type": "json_schema", "json_schema": RESPONSE_SCHEMA},
            temperature=0,
        )
        content = completion.choices[0].message.content
        if not content:
            raise ValueError("empty completion")
        return to_parsed_task(json.loads(content), request, tz)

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
        completion = await self._client.chat.completions.create(
            model=self._model,
            messages=[
                {"role": "system", "content": RECOMMEND_PROMPT},
                {"role": "user", "content": json.dumps(payload)},
            ],
            response_format={"type": "json_schema", "json_schema": RECOMMEND_SCHEMA},
            temperature=0.2,
        )
        content = completion.choices[0].message.content
        if not content:
            raise ValueError("empty completion")
        result = to_recommendation(json.loads(content), request)
        if result is None:
            raise ValueError("completion did not rank exactly the given tasks")
        return result


def shorten(text: str) -> str:
    if len(text) <= MAX_RATIONALE_LENGTH:
        return text
    cut = text[: MAX_RATIONALE_LENGTH - 1]
    if " " in cut:
        cut = cut[: cut.rindex(" ")]
    return cut.rstrip(" ,;:.") + "…"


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
