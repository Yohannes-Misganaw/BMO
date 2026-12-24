from datetime import datetime, time
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, field_validator, model_validator


def check_timezone(value: str) -> str:
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError(f"unknown time zone: {value}") from exc
    return value


def check_aware(value: datetime | None) -> datetime | None:
    if value is not None and value.tzinfo is None:
        raise ValueError("datetimes must include a UTC offset")
    return value


class ParseRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    now: datetime
    timezone: str = "UTC"
    categories: list[str] = Field(default_factory=lambda: ["Academic", "Personal", "Work"], min_length=1)

    _timezone = field_validator("timezone")(check_timezone)
    _now = field_validator("now")(check_aware)


class ParsedTask(BaseModel):
    title: str
    description: str | None = None
    due_at: datetime | None = None
    estimated_minutes: int | None = None
    category: str
    importance: int = Field(ge=1, le=5)
    tags: list[str] = Field(default_factory=list)
    source: Literal["openai", "rules"]


class PriorityRequest(BaseModel):
    importance: int = Field(ge=1, le=5)
    due_at: datetime | None = None
    estimated_minutes: int | None = Field(default=None, gt=0)
    category: str
    now: datetime
    category_completion_rate: float | None = Field(default=None, ge=0, le=1)

    _datetimes = field_validator("now", "due_at")(check_aware)


class PriorityResponse(BaseModel):
    score: float


class RecommendTask(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=200)
    due_at: datetime | None = None
    estimated_minutes: int | None = Field(default=None, gt=0)
    importance: int = Field(ge=1, le=5)
    priority_score: float = Field(ge=0, le=100)
    category: str = Field(min_length=1, max_length=50)

    _due = field_validator("due_at")(check_aware)


class RecommendRequest(BaseModel):
    now: datetime
    timezone: str = "UTC"
    tasks: list[RecommendTask] = Field(min_length=1, max_length=20)

    _timezone = field_validator("timezone")(check_timezone)
    _now = field_validator("now")(check_aware)

    @field_validator("tasks")
    @classmethod
    def unique_ids(cls, value: list[RecommendTask]) -> list[RecommendTask]:
        if len({t.id for t in value}) != len(value):
            raise ValueError("task ids must be unique")
        return value


class RecommendItem(BaseModel):
    id: str
    rationale: str


class RecommendResponse(BaseModel):
    items: list[RecommendItem]
    source: Literal["openai", "rules"]


class ReminderTask(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    due_at: datetime
    estimated_minutes: int | None = Field(default=None, gt=0)
    importance: int = Field(ge=1, le=5)
    priority_score: float = Field(ge=0, le=100)
    category: str = Field(min_length=1, max_length=50)

    _due = field_validator("due_at")(check_aware)


class ReminderRequest(BaseModel):
    now: datetime
    timezone: str = "UTC"
    task: ReminderTask
    window_start: time
    window_end: time
    max_reminders: int = Field(ge=1, le=5)

    _timezone = field_validator("timezone")(check_timezone)
    _now = field_validator("now")(check_aware)

    @field_validator("window_start", "window_end")
    @classmethod
    def local_time(cls, value: time) -> time:
        if value.tzinfo is not None:
            raise ValueError("window times are local and must not include a UTC offset")
        return value

    @model_validator(mode="after")
    def window_in_order(self) -> "ReminderRequest":
        if self.window_start >= self.window_end:
            raise ValueError("window_start must be before window_end")
        return self


class PlannedReminder(BaseModel):
    at: datetime
    guidance: str | None = None


class ReminderResponse(BaseModel):
    reminders: list[PlannedReminder]
    source: Literal["openai", "rules"]


class EvaluateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    due_at: datetime | None = None
    now: datetime
    timezone: str = "UTC"
    categories: list[str] = Field(min_length=1)

    _timezone = field_validator("timezone")(check_timezone)
    _datetimes = field_validator("now", "due_at")(check_aware)


class EvaluateResponse(BaseModel):
    category: str
    importance: int = Field(ge=1, le=5)
    source: Literal["openai", "rules"]


class PriorityItem(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    importance: int = Field(ge=1, le=5)
    due_at: datetime | None = None
    estimated_minutes: int | None = Field(default=None, gt=0)
    category_completion_rate: float | None = Field(default=None, ge=0, le=1)

    _due = field_validator("due_at")(check_aware)


class PriorityBatchRequest(BaseModel):
    now: datetime
    items: list[PriorityItem] = Field(max_length=1000)

    _now = field_validator("now")(check_aware)


class PriorityScore(BaseModel):
    id: str
    score: float


class PriorityBatchResponse(BaseModel):
    scores: list[PriorityScore]


class ReviewTask(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    due_at: datetime
    estimated_minutes: int | None = Field(default=None, gt=0)
    importance: int = Field(ge=1, le=5)

    _due = field_validator("due_at")(check_aware)


class WeeklyReviewRequest(BaseModel):
    now: datetime
    timezone: str = "UTC"
    completed_count: int = Field(ge=0)
    deferred_count: int = Field(ge=0)
    overdue_count: int = Field(ge=0)
    completed: list[str] = Field(default_factory=list, max_length=20)
    deferred: list[str] = Field(default_factory=list, max_length=20)
    overdue: list[ReviewTask] = Field(default_factory=list, max_length=20)
    upcoming: list[ReviewTask] = Field(default_factory=list, max_length=20)

    _timezone = field_validator("timezone")(check_timezone)
    _now = field_validator("now")(check_aware)


class WeeklyReviewResponse(BaseModel):
    summary: str
    suggestions: list[str]
    source: Literal["openai", "rules"]
