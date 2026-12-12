import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.llm import to_parsed_task
from app.main import app
from app.schemas import ParseRequest

TOKEN = "test-token"


@pytest.fixture
def client():
    app.dependency_overrides[get_settings] = lambda: Settings(ai_service_token=TOKEN, openai_api_key="")
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_rejects_missing_or_wrong_token(client):
    body = {"text": "x", "now": "2026-12-09T07:00:00Z"}
    assert client.post("/v1/parse", json=body).status_code == 401
    assert client.post("/v1/parse", json=body, headers={"x-internal-token": "nope"}).status_code == 401


def test_parse_uses_rules_without_api_key(client):
    res = client.post(
        "/v1/parse",
        headers={"x-internal-token": TOKEN},
        json={"text": "study for exam tomorrow 2 hours", "now": "2026-12-09T07:00:00Z", "timezone": "UTC"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["source"] == "rules"
    assert body["category"] == "Academic"
    assert body["estimated_minutes"] == 120
    assert body["due_at"].startswith("2026-12-10T23:59")


def test_parse_validates_timezone(client):
    res = client.post(
        "/v1/parse",
        headers={"x-internal-token": TOKEN},
        json={"text": "x", "now": "2026-12-09T07:00:00Z", "timezone": "Mars/Olympus"},
    )
    assert res.status_code == 422


def test_priority_endpoint(client):
    res = client.post(
        "/v1/priority",
        headers={"x-internal-token": TOKEN},
        json={"importance": 5, "due_at": "2026-12-09T06:00:00Z", "category": "Work", "now": "2026-12-09T07:00:00Z"},
    )
    assert res.status_code == 200
    assert 0 < res.json()["score"] <= 100


def test_priority_rejects_naive_datetimes(client):
    res = client.post(
        "/v1/priority",
        headers={"x-internal-token": TOKEN},
        json={"importance": 3, "due_at": "2026-12-09T06:00:00", "category": "Work", "now": "2026-12-09T07:00:00Z"},
    )
    assert res.status_code == 422


def test_llm_output_is_normalised_to_utc_and_known_category():
    from datetime import datetime, timezone
    from zoneinfo import ZoneInfo

    request = ParseRequest(
        text="client call", now=datetime(2026, 12, 9, 7, tzinfo=timezone.utc), timezone="Africa/Addis_Ababa",
        categories=["Academic", "Personal", "Work"],
    )
    task = to_parsed_task(
        {"title": "Client call", "description": None, "due_local": "2026-12-10T09:00", "estimated_minutes": 0,
         "category": "invented", "importance": 9, "tags": ["#sales"]},
        request,
        ZoneInfo("Africa/Addis_Ababa"),
    )
    assert task.due_at == datetime(2026, 12, 10, 6, 0, tzinfo=timezone.utc)
    assert task.category == "Work"
    assert task.importance == 5
    assert task.estimated_minutes is None
    assert task.tags == ["sales"]
