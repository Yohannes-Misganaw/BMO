from datetime import datetime, timedelta, timezone

from app.priority import priority_score

NOW = datetime(2026, 12, 9, 7, 0, tzinfo=timezone.utc)


def score(**kwargs):
    defaults = dict(importance=3, due_at=None, estimated_minutes=None, now=NOW, category_completion_rate=None)
    defaults.update(kwargs)
    return priority_score(**defaults)


def test_score_is_bounded():
    assert 0 <= score(importance=1, category_completion_rate=1.0) <= 100
    top = score(importance=5, due_at=NOW - timedelta(hours=1), estimated_minutes=600, category_completion_rate=0.0)
    assert top == 100


def test_closer_deadlines_score_higher():
    soon = score(due_at=NOW + timedelta(hours=6))
    later = score(due_at=NOW + timedelta(days=6))
    undated = score()
    assert soon > later > undated


def test_importance_and_effort_raise_score():
    due = NOW + timedelta(days=2)
    assert score(importance=5, due_at=due) > score(importance=2, due_at=due)
    assert score(due_at=due, estimated_minutes=600) > score(due_at=due, estimated_minutes=15)


def test_lagging_category_gets_a_boost():
    assert score(category_completion_rate=0.1) > score(category_completion_rate=0.9)
