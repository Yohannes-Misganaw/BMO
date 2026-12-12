import math
from datetime import datetime

URGENCY_WEIGHT = 0.45
IMPORTANCE_WEIGHT = 0.35
EFFORT_WEIGHT = 0.10
CATEGORY_WEIGHT = 0.10
URGENCY_DECAY_HOURS = 72.0
UNDATED_URGENCY = 0.05


def urgency(due_at: datetime | None, now: datetime) -> float:
    if due_at is None:
        return UNDATED_URGENCY
    hours_left = (due_at - now).total_seconds() / 3600
    if hours_left <= 0:
        return 1.0
    return math.exp(-hours_left / URGENCY_DECAY_HOURS)


def effort_pressure(due_at: datetime | None, estimated_minutes: int | None, now: datetime) -> float:
    if due_at is None or not estimated_minutes:
        return 0.0
    hours_left = max((due_at - now).total_seconds() / 3600, 1.0)
    return min(1.0, (estimated_minutes / 60) / hours_left * 4)


def category_lag(completion_rate: float | None) -> float:
    return 0.5 if completion_rate is None else 1.0 - completion_rate


def priority_score(
    importance: int,
    due_at: datetime | None,
    estimated_minutes: int | None,
    now: datetime,
    category_completion_rate: float | None,
) -> float:
    raw = (
        URGENCY_WEIGHT * urgency(due_at, now)
        + IMPORTANCE_WEIGHT * (importance - 1) / 4
        + EFFORT_WEIGHT * effort_pressure(due_at, estimated_minutes, now)
        + CATEGORY_WEIGHT * category_lag(category_completion_rate)
    )
    return round(min(max(raw, 0.0), 1.0) * 100, 2)
