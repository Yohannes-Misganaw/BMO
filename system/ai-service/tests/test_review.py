import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.llm import to_evaluation, to_weekly_review
from app.main import app, get_llm
from app.review import weekly_review_with_rules
from app.schemas import EvaluateRequest, WeeklyReviewRequest

TOKEN = "test-token"
HEADERS = {"x-internal-token": TOKEN}
NOW = "2026-12-13T15:00:00Z"
CATEGORIES = ["Academic", "Personal", "Work", "Garden"]


@pytest.fixture
def client():
    app.dependency_overrides[get_settings] = lambda: Settings(ai_service_token=TOKEN, openai_api_key="")
    yield TestClient(app)
    app.dependency_overrides.clear()


def review(**overrides):
    base = {"now": NOW, "timezone": "Africa/Addis_Ababa", "completed_count": 0, "deferred_count": 0, "overdue_count": 0}
    return weekly_review_with_rules(WeeklyReviewRequest(**{**base, **overrides}))


@pytest.mark.parametrize(
    ("counts", "expected"),
    [
        ((3, 0, 0), "You finished 3 tasks this week. Nothing is deferred or overdue."),
        ((1, 1, 1), "You finished 1 task this week. 1 task moved to a later date and 1 task is overdue."),
        ((0, 0, 2), "Nothing was finished this week. 2 tasks are overdue."),
    ],
)
def test_rule_summary(counts, expected):
    completed, deferred, overdue = counts
    assert review(completed_count=completed, deferred_count=deferred, overdue_count=overdue).summary == expected


def test_rule_suggestions_name_the_right_tasks():
    result = review(
        overdue=[
            {"title": "Newer", "due_at": "2026-12-12T09:00:00Z", "importance": 5},
            {"title": "Oldest", "due_at": "2026-12-09T09:00:00Z", "importance": 1},
        ],
        upcoming=[
            {"title": "Soon but minor", "due_at": "2026-12-14T09:00:00Z", "importance": 2},
            {"title": "Exam", "due_at": "2026-12-15T09:00:00Z", "importance": 5, "estimated_minutes": 300},
            {"title": "Report", "due_at": "2026-12-18T09:00:00Z", "importance": 3, "estimated_minutes": 180},
        ],
        deferred=["Clean desk"],
    )
    assert result.suggestions == [
        "Finish or reschedule “Oldest”, overdue since Wednesday.",
        "Put “Exam” first: it is due Tuesday at 12:00 PM.",
        "Start “Report” early, since it is about 3 hours of work.",
        "Decide whether “Clean desk” still matters, or break it into smaller steps.",
    ]


def test_rule_suggestions_for_an_empty_week():
    assert len(review().suggestions) == 1


def test_weekly_review_endpoint(client):
    body = {"now": NOW, "completed_count": 2, "deferred_count": 0, "overdue_count": 0}
    assert client.post("/v1/weekly-review", json=body).status_code == 401
    res = client.post("/v1/weekly-review", json=body, headers=HEADERS)
    assert res.status_code == 200
    assert res.json()["source"] == "rules"


def test_llm_weekly_review_is_checked_and_trimmed():
    assert to_weekly_review({"summary": "Good", "suggestions": []}) is None
    assert to_weekly_review({"summary": " ", "suggestions": ["x"]}) is None
    result = to_weekly_review({"summary": "Good\n week", "suggestions": ["a", " ", "b", "c", "d", "e"]})
    assert result.summary == "Good week"
    assert result.suggestions == ["a", "b", "c", "d"]


def test_evaluate_uses_title_and_description(client):
    body = {"title": "Read chapter 4", "description": "urgent, for the exam", "now": NOW, "categories": CATEGORIES}
    res = client.post("/v1/evaluate", json=body, headers=HEADERS)
    assert res.json() == {"category": "Academic", "importance": 5, "source": "rules"}
    res = client.post("/v1/evaluate", json={**body, "title": "Water the garden", "description": None}, headers=HEADERS)
    assert res.json() == {"category": "Garden", "importance": 3, "source": "rules"}


def test_llm_evaluation_must_use_a_known_category():
    request = EvaluateRequest(title="x", now=NOW, categories=CATEGORIES)
    assert to_evaluation({"category": "garden", "importance": 9}, request).model_dump() == {
        "category": "Garden",
        "importance": 5,
        "source": "openai",
    }
    with pytest.raises(ValueError):
        to_evaluation({"category": "Space", "importance": 3}, request)


class BrokenLlm:
    async def evaluate(self, request):
        raise ValueError("no")

    async def weekly_review(self, request):
        raise ValueError("no")


def test_falls_back_to_rules_when_the_llm_fails(client):
    app.dependency_overrides[get_llm] = lambda: BrokenLlm()
    evaluated = client.post("/v1/evaluate", json={"title": "x", "now": NOW, "categories": CATEGORIES}, headers=HEADERS)
    assert evaluated.json()["source"] == "rules"
    body = {"now": NOW, "completed_count": 0, "deferred_count": 0, "overdue_count": 0}
    assert client.post("/v1/weekly-review", json=body, headers=HEADERS).json()["source"] == "rules"


def test_batch_scores_match_single_scores(client):
    items = [
        {"id": "a", "importance": 5, "due_at": "2026-12-14T09:00:00Z", "estimated_minutes": 60},
        {"id": "b", "importance": 2, "category_completion_rate": 0.9},
    ]
    batch = client.post("/v1/priority/batch", json={"now": NOW, "items": items}, headers=HEADERS).json()["scores"]
    for item, scored in zip(items, batch, strict=True):
        fields = {k: v for k, v in item.items() if k != "id"}
        single = client.post("/v1/priority", json={**fields, "category": "Work", "now": NOW}, headers=HEADERS)
        assert scored == {"id": item["id"], "score": single.json()["score"]}
    assert batch[0]["score"] > batch[1]["score"]


def test_only_long_tasks_get_a_start_early_suggestion():
    upcoming = [
        {"title": "Exam", "due_at": "2026-12-15T09:00:00Z", "importance": 5},
        {"title": "Call", "due_at": "2026-12-18T09:00:00Z", "importance": 3, "estimated_minutes": 30},
    ]
    assert review(upcoming=upcoming).suggestions == ["Put “Exam” first: it is due Tuesday at 12:00 PM."]
