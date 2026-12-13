from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from .recommend import effort_phrase
from .schemas import PlannedReminder, ReminderRequest, ReminderResponse, ReminderTask

MIN_GAP = timedelta(minutes=30)
HIGH_PRIORITY = 70


def _next_window_start(local: datetime, request: ReminderRequest) -> datetime:
    start = local.replace(hour=request.window_start.hour, minute=request.window_start.minute, second=0, microsecond=0)
    return start if local.time() < request.window_start else start + timedelta(days=1)


def _previous_window_end(local: datetime, request: ReminderRequest) -> datetime:
    end = local.replace(hour=request.window_end.hour, minute=request.window_end.minute, second=0, microsecond=0)
    end -= timedelta(minutes=1)
    return end if local.time() >= request.window_end else end - timedelta(days=1)


def fit_to_window(at: datetime, request: ReminderRequest) -> datetime | None:
    tz = ZoneInfo(request.timezone)
    local = at.astimezone(tz)
    if request.window_start <= local.time() < request.window_end:
        return at
    later = _next_window_start(local, request)
    if later < request.task.due_at:
        return later
    earlier = _previous_window_end(local, request)
    if earlier > request.now:
        return earlier
    return None


def plan(request: ReminderRequest, wanted: list[tuple[timedelta, str | None]]) -> list[PlannedReminder]:
    chosen: list[tuple[datetime, str | None]] = []
    for before_due, guidance in wanted:
        if len(chosen) >= request.max_reminders:
            break
        fitted = fit_to_window(request.task.due_at - before_due, request)
        if fitted is None or fitted <= request.now or fitted >= request.task.due_at:
            continue
        if any(abs(fitted - existing) < MIN_GAP for existing, _ in chosen):
            continue
        chosen.append((fitted, guidance))
    if not chosen and request.now < request.task.due_at:
        soonest = fit_to_window(request.now + timedelta(minutes=1), request)
        if soonest is not None and request.now < soonest < request.task.due_at:
            chosen.append((soonest, wanted[0][1] if wanted else None))
    chosen.sort(key=lambda item: item[0])
    return [PlannedReminder(at=at, guidance=guidance) for at, guidance in chosen]


def rule_offsets(task: ReminderTask) -> list[tuple[timedelta, str | None]]:
    minutes = task.estimated_minutes
    lead = timedelta(minutes=max(60, round(minutes * 1.5))) if minutes else timedelta(hours=2)
    lead_guidance = (
        f"It's {effort_phrase(minutes)}, so now is a good time to start."
        if minutes
        else "A good moment to finish it off."
    )
    day_guidance = f"Set aside time for it: {effort_phrase(minutes)}." if minutes else None
    offsets: list[tuple[timedelta, str | None]] = [(lead, lead_guidance), (timedelta(hours=24), day_guidance)]
    if task.priority_score >= HIGH_PRIORITY or task.importance >= 4:
        offsets.append((timedelta(hours=72), "It's high priority, so starting early avoids a last-minute crunch."))
    return offsets


def reminders_with_rules(request: ReminderRequest) -> ReminderResponse:
    return ReminderResponse(reminders=plan(request, rule_offsets(request.task)), source="rules")
