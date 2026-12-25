import asyncio
from types import SimpleNamespace

import pytest

from app.cache import AnswerCache
from app.llm import OpenAIAssistant
from app.schemas import EvaluateRequest, ParseRequest, WeeklyReviewRequest


@pytest.fixture
def openai():
    assistant = OpenAIAssistant("key", "model", 1.0)
    calls = []
    replies = {
        "task_evaluation": '{"category": "Work", "importance": 4}',
        "parsed_task": '{"title": "Call Sam", "category": "Work", "importance": 3, "tags": []}',
        "weekly_review": '{"summary": "Two tasks done.", "suggestions": ["Plan Monday."]}',
    }

    async def create(**request):
        name = request["response_format"]["json_schema"]["name"]
        calls.append(name)
        message = SimpleNamespace(content=replies[name])
        return SimpleNamespace(choices=[SimpleNamespace(message=message)], usage=None)

    assistant._client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    return SimpleNamespace(assistant=assistant, calls=calls, replies=replies)


def evaluate(openai, title="Essay", now="2026-12-13T09:00:00Z"):
    request = EvaluateRequest(title=title, now=now, categories=["Academic", "Work"])
    return asyncio.run(openai.assistant.evaluate(request))


def parse(openai, now):
    return asyncio.run(openai.assistant.parse(ParseRequest(text="call Sam in 2 hours", now=now, categories=["Work"])))


def test_asks_openai_once_a_day_about_an_unchanged_task(openai):
    first = evaluate(openai)
    assert evaluate(openai, now="2026-12-13T18:30:00Z") == first
    assert len(openai.calls) == 1
    evaluate(openai, title="Essay, final version")
    evaluate(openai, now="2026-12-14T09:00:00Z")
    assert len(openai.calls) == 3


def test_does_not_reuse_a_sentence_once_the_minute_has_passed(openai):
    parse(openai, "2026-12-13T09:00:05Z")
    parse(openai, "2026-12-13T09:00:50Z")
    assert len(openai.calls) == 1
    parse(openai, "2026-12-13T09:01:00Z")
    assert len(openai.calls) == 2


def weekly_review(openai):
    request = WeeklyReviewRequest(now="2026-12-13T18:00:00Z", completed_count=2, deferred_count=0, overdue_count=0)
    return asyncio.run(openai.assistant.weekly_review(request))


@pytest.mark.parametrize(
    ("ask", "name", "unusable"),
    [
        (evaluate, "task_evaluation", '{"category": "Unknown", "importance": 4}'),
        (weekly_review, "weekly_review", '{"summary": "", "suggestions": []}'),
    ],
)
def test_does_not_keep_an_unusable_answer(openai, ask, name, unusable):
    usable = openai.replies[name]
    openai.replies[name] = unusable
    with pytest.raises(ValueError):
        ask(openai)
    openai.replies[name] = usable
    assert ask(openai).source == "openai"


def test_drops_expired_answers_before_ones_that_are_still_valid(monkeypatch):
    clock = SimpleNamespace(now=0.0)
    monkeypatch.setattr("app.cache.time.monotonic", lambda: clock.now)
    cache = AnswerCache(max_answers=2, keep_seconds=60)
    cache.put("expiring", {"n": 1})
    clock.now = 30
    cache.put("valid", {"n": 2})
    clock.now = 59
    cache.get("expiring")
    clock.now = 61
    cache.put("new", {"n": 3})
    assert [cache.get(k) for k in ("expiring", "valid", "new")] == [None, {"n": 2}, {"n": 3}]


def test_forgets_old_answers(monkeypatch):
    clock = SimpleNamespace(now=0.0)
    monkeypatch.setattr("app.cache.time.monotonic", lambda: clock.now)
    cache = AnswerCache(max_answers=2, keep_seconds=60)
    cache.put("a", {"n": 1})
    cache.put("b", {"n": 2})
    assert cache.get("a") == {"n": 1}
    cache.put("c", {"n": 3})
    assert [cache.get(k) for k in "abc"] == [{"n": 1}, None, {"n": 3}]
    clock.now = 61
    assert cache.get("a") is None
