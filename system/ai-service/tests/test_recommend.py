from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.llm import to_recommendation
from app.main import app
from app.recommend import recommend_with_rules
from app.schemas import RecommendRequest

TOKEN = "test-token"
NOW = "2026-12-09T07:00:00Z"


def task(task_id: str, **overrides):
    base = {"id": task_id, "title": f"Task {task_id}", "importance": 3, "priority_score": 50, "category": "Work"}
    base.update(overrides)
    return base


def request(*tasks, tz="Africa/Addis_Ababa"):
    return RecommendRequest(now=NOW, timezone=tz, tasks=list(tasks))


@pytest.mark.parametrize(
    ("overrides", "expected"),
    [
        ({"due_at": "2026-12-09T14:00:00Z"}, "Due today at 5:00 PM."),
        ({"due_at": "2026-12-10T06:00:00Z", "importance": 5}, "Due tomorrow at 9:00 AM and marked critical."),
        (
            {"due_at": "2026-12-11T14:00:00Z", "importance": 4, "estimated_minutes": 180},
            "Due Friday at 5:00 PM, marked high importance and about 3 hours of work.",
        ),
        ({"due_at": "2026-12-08T09:00:00Z"}, "Overdue since yesterday."),
        ({"due_at": "2026-12-05T09:00:00Z"}, "Overdue since Saturday."),
        ({"due_at": "2026-12-03T09:00:00Z"}, "Overdue since Thursday."),
        ({"due_at": "2026-12-02T09:00:00Z"}, "Overdue since Wed, Dec 2."),
        ({"due_at": "2025-11-20T09:00:00Z"}, "Overdue since Thu, Nov 20, 2025."),
        ({"due_at": "2026-12-15T14:00:00Z"}, "Due Tuesday at 5:00 PM."),
        ({"due_at": "2026-12-16T05:00:00Z"}, "Due Wed, Dec 16 at 8:00 AM."),
        ({"due_at": "2026-12-09T05:00:00Z"}, "Overdue since 8:00 AM today."),
        ({"estimated_minutes": 20}, "A quick 20-minute task."),
        ({"estimated_minutes": 90}, "About 1.5 hours of work."),
        ({}, "One of your highest-priority open tasks right now."),
    ],
)
def test_rule_rationales(overrides, expected):
    result = recommend_with_rules(request(task("a", **overrides)))
    assert result.source == "rules"
    assert result.items[0].rationale == expected


def test_rules_keep_the_given_order():
    result = recommend_with_rules(request(task("b"), task("a"), task("c")))
    assert [i.id for i in result.items] == ["b", "a", "c"]


def test_duplicate_ids_are_rejected():
    with pytest.raises(ValueError):
        request(task("a"), task("a"))


def test_llm_output_must_cover_exactly_the_given_tasks():
    req = request(task("a"), task("b"))
    good = to_recommendation(
        {"items": [{"id": "b", "rationale": "  Due   soon. "}, {"id": "a", "rationale": "Important."}]}, req
    )
    assert good is not None
    assert [(i.id, i.rationale) for i in good.items] == [("b", "Due soon."), ("a", "Important.")]
    assert good.source == "openai"

    assert to_recommendation({"items": [{"id": "a", "rationale": "x"}]}, req) is None
    assert to_recommendation({"items": [{"id": "a", "rationale": "x"}, {"id": "z", "rationale": "y"}]}, req) is None
    assert to_recommendation({"items": [{"id": "a", "rationale": "x"}, {"id": "a", "rationale": "y"}]}, req) is None
    assert to_recommendation({"items": [{"id": "a", "rationale": " "}, {"id": "b", "rationale": "y"}]}, req) is None


def test_long_llm_rationales_are_truncated():
    req = request(task("a"))
    result = to_recommendation({"items": [{"id": "a", "rationale": "word " * 200}]}, req)
    assert result is not None
    rationale = result.items[0].rationale
    assert len(rationale) <= 300
    assert rationale.endswith("word…")


@pytest.fixture
def client():
    app.dependency_overrides[get_settings] = lambda: Settings(ai_service_token=TOKEN, openai_api_key="")
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_endpoint_requires_token_and_uses_rules_without_key(client):
    body = {"now": NOW, "timezone": "UTC", "tasks": [task("a", due_at="2026-12-09T17:00:00Z")]}
    assert client.post("/v1/recommend", json=body).status_code == 401
    res = client.post("/v1/recommend", json=body, headers={"x-internal-token": TOKEN})
    assert res.status_code == 200
    assert res.json() == {"items": [{"id": "a", "rationale": "Due today at 5:00 PM."}], "source": "rules"}


def test_endpoint_rejects_empty_task_list(client):
    res = client.post("/v1/recommend", json={"now": NOW, "tasks": []}, headers={"x-internal-token": TOKEN})
    assert res.status_code == 422


def test_now_is_parsed_as_aware():
    assert request(task("a")).now == datetime(2026, 12, 9, 7, tzinfo=timezone.utc)


def test_overdue_during_repeated_fall_back_hour():
    req = RecommendRequest(
        now="2026-11-01T06:40:00Z",
        timezone="America/New_York",
        tasks=[task("a", due_at="2026-11-01T05:45:00Z")],
    )
    assert recommend_with_rules(req).items[0].rationale == "Overdue since 1:45 AM today."
