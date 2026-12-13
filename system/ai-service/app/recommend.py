from datetime import datetime
from zoneinfo import ZoneInfo

from .schemas import RecommendItem, RecommendRequest, RecommendResponse, RecommendTask


def _clock(moment: datetime) -> str:
    hour = moment.hour % 12 or 12
    return f"{hour}:{moment.minute:02d} {'AM' if moment.hour < 12 else 'PM'}"


def _date(moment: datetime, now_local: datetime) -> str:
    year = f", {moment.year}" if moment.year != now_local.year else ""
    return f"{moment:%a}, {moment:%b} {moment.day}{year}"


def _due_phrase(due: datetime, now_local: datetime) -> str:
    days = (due.date() - now_local.date()).days
    if due.timestamp() <= now_local.timestamp():
        if days == 0:
            return f"overdue since {_clock(due)} today"
        if days == -1:
            return "overdue since yesterday"
        return f"overdue since {due.strftime('%A')}" if days > -7 else f"overdue since {_date(due, now_local)}"
    if days == 0:
        return f"due today at {_clock(due)}"
    if days == 1:
        return f"due tomorrow at {_clock(due)}"
    if days < 7:
        return f"due {due.strftime('%A')} at {_clock(due)}"
    return f"due {_date(due, now_local)} at {_clock(due)}"


def _effort_phrase(minutes: int) -> str:
    if minutes <= 30:
        return f"a quick {minutes}-minute task"
    hours = minutes / 60
    if hours < 1:
        return f"about {minutes} minutes of work"
    shown = f"{hours:g}" if hours * 2 == int(hours * 2) else f"{round(hours)}"
    return f"about {shown} hour{'' if shown == '1' else 's'} of work"


def rule_rationale(task: RecommendTask, now_local: datetime, tz: ZoneInfo) -> str:
    clauses: list[str] = []
    if task.due_at is not None:
        clauses.append(_due_phrase(task.due_at.astimezone(tz), now_local))
    if task.importance == 5:
        clauses.append("marked critical")
    elif task.importance == 4:
        clauses.append("marked high importance")
    if task.estimated_minutes:
        clauses.append(_effort_phrase(task.estimated_minutes))
    if not clauses:
        return "One of your highest-priority open tasks right now."
    sentence = clauses[0] if len(clauses) == 1 else ", ".join(clauses[:-1]) + " and " + clauses[-1]
    return sentence[0].upper() + sentence[1:] + "."


def recommend_with_rules(request: RecommendRequest) -> RecommendResponse:
    tz = ZoneInfo(request.timezone)
    now_local = request.now.astimezone(tz)
    return RecommendResponse(
        items=[RecommendItem(id=t.id, rationale=rule_rationale(t, now_local, tz)) for t in request.tasks],
        source="rules",
    )
