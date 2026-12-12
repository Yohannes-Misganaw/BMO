from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, field_validator


class ParseRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    now: datetime
    timezone: str = "UTC"
    categories: list[str] = Field(default_factory=lambda: ["Academic", "Personal", "Work"], min_length=1)

    @field_validator("timezone")
    @classmethod
    def known_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError(f"unknown time zone: {value}") from exc
        return value

    @field_validator("now")
    @classmethod
    def aware_now(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("now must include a UTC offset")
        return value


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

    @field_validator("now", "due_at")
    @classmethod
    def aware_datetimes(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            raise ValueError("datetimes must include a UTC offset")
        return value


class PriorityResponse(BaseModel):
    score: float
