import json
import logging
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from openai import AsyncOpenAI

from .rules import infer_category
from .schemas import ParsedTask, ParseRequest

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


class OpenAIParser:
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
