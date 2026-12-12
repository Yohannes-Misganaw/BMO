from datetime import datetime, timezone

import pytest

from app.rules import parse_with_rules
from app.schemas import ParseRequest

NOW = datetime(2026, 12, 9, 7, 0, tzinfo=timezone.utc)
TZ = "Africa/Addis_Ababa"


def parse(text: str, categories: list[str] | None = None):
    return parse_with_rules(
        ParseRequest(text=text, now=NOW, timezone=TZ, categories=categories or ["Academic", "Personal", "Work"])
    )


def utc(*args: int) -> datetime:
    return datetime(*args, tzinfo=timezone.utc)


def test_document_example_sentence():
    task = parse("submit data structures assignment by Friday at five in the afternoon, should take about three hours")
    assert task.title == "Submit data structures assignment"
    assert task.due_at == utc(2026, 12, 11, 14, 0)
    assert task.estimated_minutes == 180
    assert task.category == "Academic"


@pytest.mark.parametrize(
    ("text", "expected_due", "expected_title"),
    [
        ("call mom tomorrow", utc(2026, 12, 10, 20, 59), "Call mom"),
        ("pay rent today at 6pm", utc(2026, 12, 9, 15, 0), "Pay rent"),
        ("gym tonight", utc(2026, 12, 9, 18, 0), "Gym"),
        ("team meeting at 9am", utc(2026, 12, 10, 6, 0), "Team meeting"),
        ("finish report next friday", utc(2026, 12, 18, 20, 59), "Finish report"),
        ("renew passport on Dec 20th", utc(2026, 12, 20, 20, 59), "Renew passport"),
        ("dentist 3 jan 14:30", utc(2027, 1, 3, 11, 30), "Dentist"),
        ("water plants in 2 hours", utc(2026, 12, 9, 9, 0), "Water plants"),
        ("prepare slides in 3 days", utc(2026, 12, 12, 20, 59), "Prepare slides"),
        ("lab report due 2026-12-15 at noon", utc(2026, 12, 15, 9, 0), "Lab report"),
        ("read chapter 4", None, "Read chapter 4"),
    ],
)
def test_dates_and_titles(text, expected_due, expected_title):
    task = parse(text)
    assert task.due_at == expected_due
    assert task.title == expected_title


@pytest.mark.parametrize(
    ("text", "minutes"),
    [
        ("study for 2 hours", 120),
        ("review notes 45 min", 45),
        ("clean room, takes half an hour", 30),
        ("write essay 1.5h", 90),
        ("practice an hour and a half", 90),
    ],
)
def test_durations(text, minutes):
    assert parse(text).estimated_minutes == minutes


def test_tags_are_extracted_and_removed_from_title():
    task = parse("buy milk #groceries #Home #groceries")
    assert task.tags == ["groceries", "Home"]
    assert task.title == "Buy milk"


def test_categories_and_custom_category():
    assert parse("client meeting about budget").category == "Work"
    assert parse("buy a birthday gift").category == "Personal"
    assert parse("something vague").category == "Personal"
    assert parse("leg day at the gym", ["Academic", "Personal", "Work", "Gym"]).category == "Gym"


def test_importance_signals():
    assert parse("urgent: fix the deploy asap").importance == 5
    assert parse("final exam revision").importance == 4
    assert parse("water plants").importance == 3
    assert parse("maybe organise photos someday").importance == 2


def test_weekday_same_day_means_today():
    task = parse("submit form by wednesday")
    assert task.due_at == utc(2026, 12, 9, 20, 59)


def test_passed_time_rolls_to_tomorrow():
    task = parse("stretch at 8am")
    assert task.due_at == utc(2026, 12, 10, 5, 0)
