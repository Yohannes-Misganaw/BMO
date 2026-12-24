from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.llm import OpenAIAssistant
from app.main import app, get_llm
from app.usage import USAGE_HEADER

TOKEN = "test-token"
BODY = {"title": "Essay", "now": "2026-12-13T15:00:00Z", "categories": ["Academic", "Work"]}


@pytest.fixture
def ask():
    assistant = OpenAIAssistant("key", "model", 1.0)
    reply = {"content": '{"category": "Work", "importance": 4}'}

    async def create(**_):
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=reply["content"]))],
            usage=SimpleNamespace(prompt_tokens=120, completion_tokens=8),
        )

    assistant._client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    app.dependency_overrides[get_settings] = lambda: Settings(ai_service_token=TOKEN, openai_api_key="")

    def call(content=None, llm=True):
        if content is not None:
            reply["content"] = content
        app.dependency_overrides[get_llm] = lambda: assistant if llm else None
        return TestClient(app).post("/v1/evaluate", json=BODY, headers={"x-internal-token": TOKEN})

    yield call
    app.dependency_overrides.clear()


def test_reports_the_tokens_openai_used(ask):
    res = ask()
    assert res.json()["source"] == "openai"
    assert res.headers[USAGE_HEADER] == "120,8"


def test_reports_tokens_even_when_the_answer_is_unusable(ask):
    res = ask(content="{}")
    assert res.json()["source"] == "rules"
    assert res.headers[USAGE_HEADER] == "120,8"


def test_leaves_the_header_out_without_an_openai_call(ask):
    assert USAGE_HEADER not in ask(llm=False).headers
