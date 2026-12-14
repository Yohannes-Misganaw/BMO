from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.llm import to_reminders
from app.main import app
from app.reminders import reminders_with_rules
from app.schemas import ReminderRequest

TOKEN = "test-token"
NOW = "2026-12-09T07:00:00Z"


def make(due_at: str, max_reminders: int = 2, now: str = NOW, **task) -> ReminderRequest:
    body = {"title": "Lab report", "due_at": due_at, "importance": 3, "priority_score": 50, "category": "Academic"}
    body.update(task)
    return ReminderRequest(
        now=now,
        timezone="Africa/Addis_Ababa",
        task=body,
        window_start="08:00",
        window_end="21:00",
        max_reminders=max_reminders,
    )


def utc(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)


def planned(request: ReminderRequest) -> list[tuple[datetime, str | None]]:
    result = reminders_with_rules(request)
    assert result.source == "rules"
    return [(r.at.astimezone(timezone.utc), r.guidance) for r in result.reminders]


def test_day_before_and_lead_time_for_the_effort():
    assert planned(make("2026-12-11T14:00:00Z", estimated_minutes=120)) == [
        (utc("2026-12-10T14:00:00Z"), "Set aside time for it: about 2 hours of work."),
        (utc("2026-12-11T11:00:00Z"), "It's about 2 hours of work, so now is a good time to start."),
    ]


def test_moves_early_reminder_to_the_window_start_when_that_is_still_before_the_deadline():
    reminders = planned(make("2026-12-11T05:30:00Z"))
    assert reminders == [
        (utc("2026-12-10T05:30:00Z"), None),
        (utc("2026-12-11T05:00:00Z"), "A good moment to finish it off."),
    ]


def test_falls_back_to_the_previous_evening_when_the_window_opens_after_the_deadline():
    assert planned(make("2026-12-11T04:00:00Z", max_reminders=1)) == [
        (utc("2026-12-10T17:59:00Z"), "A good moment to finish it off."),
    ]


def test_high_priority_tasks_get_an_early_heads_up():
    reminders = planned(make("2026-12-12T14:00:00Z", max_reminders=3, priority_score=80))
    assert [at for at, _ in reminders] == [
        utc("2026-12-09T14:00:00Z"),
        utc("2026-12-11T14:00:00Z"),
        utc("2026-12-12T12:00:00Z"),
    ]
    assert reminders[0][1] == "It's high priority, so starting early avoids a last-minute crunch."


def test_respects_the_reminder_limit():
    assert len(planned(make("2026-12-12T14:00:00Z", max_reminders=1, priority_score=80))) == 1


def test_reminds_right_away_when_every_planned_time_has_passed():
    assert [at for at, _ in planned(make("2026-12-09T07:20:00Z"))] == [utc("2026-12-09T07:01:00Z")]


def test_skips_reminders_that_land_too_close_together():
    lead_guidance = "It's about 16 hours of work, so now is a good time to start."
    assert planned(make("2026-12-12T14:00:00Z", estimated_minutes=950)) == [
        (utc("2026-12-11T14:15:00Z"), lead_guidance),
    ]
    assert len(planned(make("2026-12-12T14:00:00Z", estimated_minutes=940))) == 2


def test_no_reminder_when_the_deadline_has_passed():
    assert planned(make("2026-12-09T06:00:00Z")) == []


def test_window_must_be_in_order():
    with pytest.raises(ValueError):
        ReminderRequest(
            now=NOW,
            timezone="UTC",
            task={"title": "x", "due_at": NOW, "importance": 3, "priority_score": 50, "category": "Work"},
            window_start="21:00",
            window_end="08:00",
            max_reminders=1,
        )


def test_llm_output_becomes_windowed_reminders():
    request = make("2026-12-11T14:00:00Z")
    data = {"reminders": [{"hours_before_due": 30, "guidance": "Draft the methods section first."}]}
    result = to_reminders(data, request)
    assert result is not None and result.source == "openai"
    assert [(r.at.astimezone(timezone.utc), r.guidance) for r in result.reminders] == [
        (utc("2026-12-10T08:00:00Z"), "Draft the methods section first."),
    ]


def test_window_times_must_be_local():
    with pytest.raises(ValueError):
        ReminderRequest(
            now=NOW,
            timezone="UTC",
            task={"title": "x", "due_at": NOW, "importance": 3, "priority_score": 50, "category": "Work"},
            window_start="08:00+00:00",
            window_end="21:00",
            max_reminders=1,
        )


def test_llm_guidance_is_capped_at_25_words():
    data = {"reminders": [{"hours_before_due": 30, "guidance": " ".join(f"w{i}" for i in range(40))}]}
    result = to_reminders(data, make("2026-12-11T14:00:00Z"))
    assert result is not None
    assert result.reminders[0].guidance == " ".join(f"w{i}" for i in range(25))


@pytest.mark.parametrize(
    "data",
    [
        {"reminders": [{"hours_before_due": -2, "guidance": "x"}]},
        {"reminders": [{"hours_before_due": 9999, "guidance": "x"}]},
        {"reminders": [{"hours_before_due": 3, "guidance": "  "}]},
        {"reminders": [{"hours_before_due": "3", "guidance": "x"}]},
        {"reminders": []},
    ],
)
def test_unusable_llm_output_is_rejected(data):
    assert to_reminders(data, make("2026-12-11T14:00:00Z")) is None


@pytest.fixture
def client():
    app.dependency_overrides[get_settings] = lambda: Settings(ai_service_token=TOKEN, openai_api_key="")
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_endpoint_uses_rules_without_a_key(client):
    body = {
        "now": NOW,
        "timezone": "Africa/Addis_Ababa",
        "task": {
            "title": "Lab report",
            "due_at": "2026-12-11T14:00:00Z",
            "importance": 3,
            "priority_score": 50,
            "category": "Academic",
        },
        "window_start": "08:00",
        "window_end": "21:00",
        "max_reminders": 2,
    }
    assert client.post("/v1/reminders", json=body).status_code == 401
    res = client.post("/v1/reminders", json=body, headers={"x-internal-token": TOKEN})
    assert res.status_code == 200
    assert res.json()["source"] == "rules"
    assert len(res.json()["reminders"]) == 2
    body["window_start"] = "22:00"
    assert client.post("/v1/reminders", json=body, headers={"x-internal-token": TOKEN}).status_code == 422
