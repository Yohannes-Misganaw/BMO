import re
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from .schemas import EvaluateRequest, EvaluateResponse, ParsedTask, ParseRequest

NUMBER_WORDS = {
    "a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
    "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12,
}
NUM_ALTERNATIVES = r"\d+(?:\.\d+)?|" + "|".join(sorted(NUMBER_WORDS, key=len, reverse=True))
NUM = "(" + NUM_ALTERNATIVES + ")"
HOUR = r"(\d{1,2}|" + "|".join(w for w in NUMBER_WORDS if w not in ("a", "an")) + r")"

WEEKDAYS = {
    "monday": 0, "mon": 0, "tuesday": 1, "tues": 1, "tue": 1, "wednesday": 2, "wed": 2,
    "thursday": 3, "thurs": 3, "thur": 3, "thu": 3, "friday": 4, "fri": 4,
    "saturday": 5, "sat": 5, "sunday": 6, "sun": 6,
}
WEEKDAY = "(" + "|".join(sorted(WEEKDAYS, key=len, reverse=True)) + ")"

MONTHS = {
    "january": 1, "jan": 1, "february": 2, "feb": 2, "march": 3, "mar": 3, "april": 4, "apr": 4,
    "may": 5, "june": 6, "jun": 6, "july": 7, "jul": 7, "august": 8, "aug": 8,
    "september": 9, "sept": 9, "sep": 9, "october": 10, "oct": 10, "november": 11, "nov": 11,
    "december": 12, "dec": 12,
}
MONTH = "(" + "|".join(sorted(MONTHS, key=len, reverse=True)) + r")\.?"

CONNECTORS = (
    r"(?:by|on|at|due|before|until|till|this|around|about|approximately|roughly|for|"
    r"should|will|would|it|take|takes|taking|lasting|and|in|the)"
)
TRAILING_CONNECTOR = re.compile(r"(?:[\s,;:\-]+|\b" + CONNECTORS + r"\b)+$", re.IGNORECASE)
LEADING_PUNCT = re.compile(r"^[\s,;:\-]+")
CONNECTOR_BEFORE_SPAN = re.compile(r"(?:\b(?:by|on|at|due|before|until|till|for|around|about)\s+)+$", re.IGNORECASE)
DURATION_LEAD_IN = re.compile(
    r"(?:,?\s*(?:(?:it|this)\s+)?(?:should|will|would|might|may)?\s*(?:take|takes|taking|lasts?|lasting|for)"
    r"\s*(?:about|around|approximately|roughly|~)?\s*|(?:about|around|approximately|roughly|~)\s*)$",
    re.IGNORECASE,
)

CATEGORY_KEYWORDS = {
    "Academic": (
        "assignment", "homework", "exam", "midterm", "final", "quiz", "study", "lecture", "class",
        "course", "lab", "thesis", "essay", "research", "chapter", "reading", "revise", "revision",
        "tutorial", "seminar", "professor", "advisor", "dsa", "semester", "project report", "submit",
    ),
    "Work": (
        "meeting", "client", "report", "email", "presentation", "invoice", "boss", "office", "sprint",
        "standup", "deploy", "proposal", "manager", "colleague", "deadline", "interview", "budget",
    ),
    "Personal": (
        "groceries", "gym", "doctor", "dentist", "birthday", "mom", "dad", "family", "friend",
        "rent", "bill", "pay", "laundry", "clean", "cook", "shopping", "church", "mosque", "workout",
    ),
}
IMPORTANCE_UP = ("urgent", "asap", "important", "critical", "exam", "final", "must", "deadline", "!")
IMPORTANCE_DOWN = ("maybe", "someday", "if time", "optional", "eventually", "whenever", "low priority")

END_OF_DAY = time(23, 59)


@dataclass
class _Scan:
    text: str
    mask: list[bool] = field(init=False)

    def __post_init__(self) -> None:
        self.mask = [False] * len(self.text)

    def visible(self) -> str:
        return "".join(" " if m else c for c, m in zip(self.text, self.mask))

    def find(self, pattern: str) -> re.Match[str] | None:
        return re.search(pattern, self.visible(), re.IGNORECASE)

    def consume(self, start: int, end: int, lead_in: re.Pattern[str] = CONNECTOR_BEFORE_SPAN) -> None:
        prefix = self.visible()[:start]
        lead = lead_in.search(prefix)
        if lead:
            start = lead.start()
        for i in range(start, end):
            self.mask[i] = True


def _number(token: str) -> float:
    token = token.lower()
    return float(NUMBER_WORDS[token]) if token in NUMBER_WORDS else float(token)


def _hour_value(token: str) -> int:
    return int(_number(token))


def _to_24h(hour: int, minute: int, meridiem: str | None) -> time | None:
    if meridiem:
        meridiem = meridiem.lower().replace(".", "")
        if not 1 <= hour <= 12:
            return None
        if meridiem == "pm" and hour != 12:
            hour += 12
        if meridiem == "am" and hour == 12:
            hour = 0
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        return None
    return time(hour, minute)


def _extract_time(scan: _Scan) -> time | None:
    m = scan.find(r"\b(?:at\s+)?" + HOUR + r"(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)(?=\W|$)")
    if m:
        parsed = _to_24h(_hour_value(m.group(1)), int(m.group(2) or 0), m.group(3))
        if parsed:
            scan.consume(m.start(), m.end())
            return parsed

    m = scan.find(
        r"\b(?:at\s+)?" + HOUR + r"(?::([0-5]\d))?\s+(?:o'?clock\s+)?"
        r"(?:in\s+the\s+(morning|afternoon|evening)|at\s+night)\b"
    )
    if m:
        period = (m.group(3) or "night").lower()
        meridiem = "am" if period == "morning" else "pm"
        parsed = _to_24h(_hour_value(m.group(1)), int(m.group(2) or 0), meridiem)
        if parsed:
            scan.consume(m.start(), m.end())
            return parsed

    m = scan.find(r"\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b")
    if m:
        scan.consume(m.start(), m.end())
        return time(int(m.group(1)), int(m.group(2)))

    m = scan.find(r"\b(?:at\s+)?(noon|midday|midnight)\b")
    if m:
        scan.consume(m.start(), m.end())
        return time(0, 0) if m.group(1).lower() == "midnight" else time(12, 0)

    m = scan.find(r"\b(?:at\s+)?" + HOUR + r"\s+o'?clock\b")
    if m:
        hour = _hour_value(m.group(1))
        parsed = _to_24h(hour, 0, "pm" if 1 <= hour <= 7 else ("am" if hour <= 12 else None))
        if parsed:
            scan.consume(m.start(), m.end())
            return parsed

    return None


def _upcoming_weekday(today: date, weekday: int, qualifier: str | None) -> date:
    days_ahead = (weekday - today.weekday()) % 7
    if qualifier and qualifier.lower() == "next":
        days_ahead = days_ahead + 7 if days_ahead else 7
    return today + timedelta(days=days_ahead)


def _extract_date(scan: _Scan, today: date, now_local: datetime) -> tuple[date | None, time | None, datetime | None]:
    m = scan.find(r"\bin\s+" + NUM + r"\s+(hours?|hrs?|minutes?|mins?)\b")
    if m:
        amount = _number(m.group(1))
        unit = m.group(2).lower()
        delta = timedelta(hours=amount) if unit.startswith("h") else timedelta(minutes=amount)
        scan.consume(m.start(), m.end())
        return None, None, now_local + delta

    m = scan.find(r"\b(?:the\s+)?day\s+after\s+tomorrow\b")
    if m:
        scan.consume(m.start(), m.end())
        return today + timedelta(days=2), None, None

    m = scan.find(r"\b(tomorrow|tmrw|tmr)\b")
    if m:
        scan.consume(m.start(), m.end())
        return today + timedelta(days=1), None, None

    m = scan.find(r"\btonight\b")
    if m:
        scan.consume(m.start(), m.end())
        return today, time(21, 0), None

    m = scan.find(r"\btoday\b")
    if m:
        scan.consume(m.start(), m.end())
        return today, None, None

    m = scan.find(r"\bin\s+" + NUM + r"\s+(days?|weeks?)\b")
    if m:
        amount = int(_number(m.group(1)))
        days = amount * 7 if m.group(2).lower().startswith("week") else amount
        scan.consume(m.start(), m.end())
        return today + timedelta(days=days), None, None

    m = scan.find(r"\bnext\s+week\b")
    if m:
        scan.consume(m.start(), m.end())
        return _upcoming_weekday(today, 0, "next" if today.weekday() == 0 else None), None, None

    m = scan.find(r"\b(\d{4})-(\d{2})-(\d{2})\b")
    if m:
        try:
            parsed = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
            scan.consume(m.start(), m.end())
            return parsed, None, None
        except ValueError:
            pass

    for pattern, month_group, day_group in (
        (r"\b" + MONTH + r"\s+(\d{1,2})(?:st|nd|rd|th)?\b(?!:\d)", 1, 2),
        (r"\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?" + MONTH + r"(?=\W|$)", 2, 1),
    ):
        m = scan.find(pattern)
        if m:
            month = MONTHS[m.group(month_group).lower()]
            day = int(m.group(day_group))
            try:
                candidate = date(today.year, month, day)
                if candidate < today:
                    candidate = date(today.year + 1, month, day)
                scan.consume(m.start(), m.end())
                return candidate, None, None
            except ValueError:
                pass

    m = scan.find(r"\b(?:(next|this)\s+)?" + WEEKDAY + r"(?:'s)?\b")
    if m:
        scan.consume(m.start(), m.end())
        return _upcoming_weekday(today, WEEKDAYS[m.group(2).lower()], m.group(1)), None, None

    return None, None, None


def _extract_period(scan: _Scan) -> time | None:
    m = scan.find(r"\b(?:this\s+|in\s+the\s+)?(morning|afternoon|evening)\b")
    if not m:
        return None
    scan.consume(m.start(), m.end())
    return {"morning": time(9, 0), "afternoon": time(15, 0), "evening": time(18, 0)}[m.group(1).lower()]


def _extract_duration(scan: _Scan) -> int | None:
    m = scan.find(r"\b(?:half\s+an?\s+hour|30\s*mins?)\b")
    if m:
        scan.consume(m.start(), m.end(), DURATION_LEAD_IN)
        return 30

    half = r"(?P<half>\s+and\s+a\s+half)?"
    m = scan.find(
        r"\b(?P<amount>" + NUM_ALTERNATIVES + r")" + half + r"\s*(?P<unit>hours?|hrs?|minutes?|mins?)\b"
        + half.replace("half>", "half_after>")
    )
    if m is None:
        m = scan.find(r"\b(?P<amount>\d+(?:\.\d+)?)\s?(?P<unit>h|m)\b")
    if m:
        groups = m.groupdict()
        amount = _number(m.group("amount")) + (0.5 if groups.get("half") or groups.get("half_after") else 0)
        unit = m.group("unit").lower()
        minutes = amount * 60 if unit.startswith("h") else amount
        if minutes > 0:
            scan.consume(m.start(), m.end(), DURATION_LEAD_IN)
            return max(1, round(minutes))
    return None


def _extract_tags(scan: _Scan) -> list[str]:
    tags: list[str] = []
    while (m := scan.find(r"(?<!\w)#([\w-]{1,50})")) is not None:
        if m.group(1).lower() not in (t.lower() for t in tags):
            tags.append(m.group(1))
        scan.consume(m.start(), m.end(), re.compile(r"(?!)"))
    return tags


def _contains(text: str, phrase: str) -> bool:
    if phrase == "!":
        return "!" in text
    return re.search(r"\b" + re.escape(phrase) + r"\b", text, re.IGNORECASE) is not None


def infer_category(text: str, categories: list[str]) -> str:
    for name in categories:
        if name not in CATEGORY_KEYWORDS and _contains(text, name):
            return name
    scores = {
        name: sum(1 for kw in keywords if _contains(text, kw))
        for name, keywords in CATEGORY_KEYWORDS.items()
        if name in categories
    }
    best = max(scores.items(), key=lambda kv: kv[1], default=(None, 0))
    if best[0] and best[1] > 0:
        return best[0]
    return "Personal" if "Personal" in categories else categories[0]


def infer_importance(text: str) -> int:
    score = 3
    if any(_contains(text, kw) for kw in IMPORTANCE_UP):
        score += 1
    if any(_contains(text, kw) for kw in ("urgent", "asap", "critical")):
        score += 1
    if any(_contains(text, kw) for kw in IMPORTANCE_DOWN):
        score -= 1
    return max(1, min(5, score))


def evaluate_with_rules(request: EvaluateRequest) -> EvaluateResponse:
    text = f"{request.title}\n{request.description or ''}"
    return EvaluateResponse(
        category=infer_category(text, request.categories), importance=infer_importance(text), source="rules"
    )


def _clean_title(raw: str, fallback: str) -> str:
    title = re.sub(r"\s+", " ", raw)
    title = re.sub(r"\s+([,;:])", r"\1", title)
    title = re.sub(r"([,;:])(?:\s*[,;:])+", r"\1", title)
    previous = None
    while previous != title:
        previous = title
        title = TRAILING_CONNECTOR.sub("", title)
        title = LEADING_PUNCT.sub("", title)
    title = title.strip(" ,;:-!.")
    if not title:
        title = fallback.strip()
    title = title[:200]
    return title[0].upper() + title[1:]


def parse_with_rules(request: ParseRequest) -> ParsedTask:
    tz = ZoneInfo(request.timezone)
    now_local = request.now.astimezone(tz)
    today = now_local.date()
    scan = _Scan(request.text)

    tags = _extract_tags(scan)
    due_date, implied_time, absolute = _extract_date(scan, today, now_local)
    explicit_time = _extract_time(scan)
    period_time = _extract_period(scan) if explicit_time is None else None
    duration = _extract_duration(scan)

    due_at: datetime | None = None
    if absolute is not None:
        due_at = absolute
    else:
        chosen_time = explicit_time or implied_time or period_time
        if due_date is None and chosen_time is not None:
            due_date = today
            if datetime.combine(today, chosen_time, tz) <= now_local:
                due_date = today + timedelta(days=1)
        if due_date is not None:
            due_at = datetime.combine(due_date, chosen_time or END_OF_DAY, tz)

    return ParsedTask(
        title=_clean_title(scan.visible(), request.text),
        description=None,
        due_at=due_at.astimezone(timezone.utc) if due_at else None,
        estimated_minutes=duration,
        category=infer_category(request.text, request.categories),
        importance=infer_importance(request.text),
        tags=tags,
        source="rules",
    )
