from zoneinfo import ZoneInfo

from .recommend import due_phrase, effort_phrase
from .schemas import WeeklyReviewRequest, WeeklyReviewResponse

LONG_TASK_MINUTES = 120


def _tasks(count: int) -> str:
    return f"{count} task" if count == 1 else f"{count} tasks"


def _summary(request: WeeklyReviewRequest) -> str:
    done = f"You finished {_tasks(request.completed_count)}" if request.completed_count else "Nothing was finished"
    rest = []
    if request.deferred_count:
        rest.append(f"{_tasks(request.deferred_count)} moved to a later date")
    if request.overdue_count:
        rest.append(f"{_tasks(request.overdue_count)} {'is' if request.overdue_count == 1 else 'are'} overdue")
    return f"{done} this week. {' and '.join(rest) or 'Nothing is deferred or overdue'}."


def _suggestions(request: WeeklyReviewRequest) -> list[str]:
    tz = ZoneInfo(request.timezone)
    now_local = request.now.astimezone(tz)
    found = []
    if request.overdue:
        oldest = min(request.overdue, key=lambda t: t.due_at)
        found.append(f"Finish or reschedule “{oldest.title}”, {due_phrase(oldest.due_at.astimezone(tz), now_local)}.")
    if request.upcoming:
        first = max(request.upcoming, key=lambda t: (t.importance, -t.due_at.timestamp()))
        found.append(f"Put “{first.title}” first: it is {due_phrase(first.due_at.astimezone(tz), now_local)}.")
        others = [t for t in request.upcoming if t is not first and (t.estimated_minutes or 0) >= LONG_TASK_MINUTES]
        if others:
            longest = max(others, key=lambda t: t.estimated_minutes or 0)
            found.append(f"Start “{longest.title}” early, since it is {effort_phrase(longest.estimated_minutes)}.")
    if request.deferred:
        found.append(f"Decide whether “{request.deferred[0]}” still matters, or break it into smaller steps.")
    return found or ["Nothing is due in the next seven days, so pick a task you want to get ahead on."]


def weekly_review_with_rules(request: WeeklyReviewRequest) -> WeeklyReviewResponse:
    return WeeklyReviewResponse(summary=_summary(request), suggestions=_suggestions(request), source="rules")
