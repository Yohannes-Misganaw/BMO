import hmac
import logging
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException

from .config import Settings, get_settings
from .llm import OpenAIAssistant
from .priority import priority_score
from .recommend import recommend_with_rules
from .reminders import reminders_with_rules
from .review import weekly_review_with_rules
from .rules import evaluate_with_rules, parse_with_rules
from .schemas import (
    EvaluateRequest,
    EvaluateResponse,
    ParsedTask,
    ParseRequest,
    PriorityBatchRequest,
    PriorityBatchResponse,
    PriorityRequest,
    PriorityResponse,
    PriorityScore,
    RecommendRequest,
    RecommendResponse,
    ReminderRequest,
    ReminderResponse,
    WeeklyReviewRequest,
    WeeklyReviewResponse,
)
from .usage import UsageHeaderMiddleware

logger = logging.getLogger("taps.ai")

app = FastAPI(title="TaPS AI Service", version="0.1.0")
app.add_middleware(UsageHeaderMiddleware)


def require_internal_token(
    settings: Annotated[Settings, Depends(get_settings)],
    x_internal_token: Annotated[str | None, Header()] = None,
) -> None:
    if not x_internal_token or not hmac.compare_digest(x_internal_token, settings.ai_service_token):
        raise HTTPException(status_code=401, detail="invalid internal token")


_assistant_cache: dict[tuple[str, str], OpenAIAssistant] = {}


def get_llm(settings: Annotated[Settings, Depends(get_settings)]) -> OpenAIAssistant | None:
    if not settings.openai_api_key:
        return None
    key = (settings.openai_api_key, settings.openai_model)
    if key not in _assistant_cache:
        _assistant_cache[key] = OpenAIAssistant(
            settings.openai_api_key, settings.openai_model, settings.openai_timeout_seconds
        )
    return _assistant_cache[key]


@app.get("/health")
def health(settings: Annotated[Settings, Depends(get_settings)]) -> dict:
    return {"status": "ok", "llm": bool(settings.openai_api_key)}


@app.post("/v1/parse", response_model=ParsedTask, dependencies=[Depends(require_internal_token)])
async def parse(
    request: ParseRequest,
    llm: Annotated[OpenAIAssistant | None, Depends(get_llm)],
) -> ParsedTask:
    if llm is not None:
        try:
            return await llm.parse(request)
        except Exception:
            logger.exception("LLM parse failed; using rule-based parser")
    return parse_with_rules(request)


@app.post("/v1/recommend", response_model=RecommendResponse, dependencies=[Depends(require_internal_token)])
async def recommend(
    request: RecommendRequest,
    llm: Annotated[OpenAIAssistant | None, Depends(get_llm)],
) -> RecommendResponse:
    if llm is not None:
        try:
            return await llm.recommend(request)
        except Exception:
            logger.exception("LLM recommendation failed; using rule-based rationales")
    return recommend_with_rules(request)


@app.post("/v1/reminders", response_model=ReminderResponse, dependencies=[Depends(require_internal_token)])
async def reminders(
    request: ReminderRequest,
    llm: Annotated[OpenAIAssistant | None, Depends(get_llm)],
) -> ReminderResponse:
    if llm is not None:
        try:
            return await llm.reminders(request)
        except Exception:
            logger.exception("LLM reminder planning failed; using rule-based reminders")
    return reminders_with_rules(request)


@app.post("/v1/priority", response_model=PriorityResponse, dependencies=[Depends(require_internal_token)])
def priority(request: PriorityRequest) -> PriorityResponse:
    return PriorityResponse(
        score=priority_score(
            request.importance,
            request.due_at,
            request.estimated_minutes,
            request.now,
            request.category_completion_rate,
        )
    )


@app.post("/v1/priority/batch", response_model=PriorityBatchResponse, dependencies=[Depends(require_internal_token)])
def priority_batch(request: PriorityBatchRequest) -> PriorityBatchResponse:
    return PriorityBatchResponse(
        scores=[
            PriorityScore(
                id=item.id,
                score=priority_score(
                    item.importance,
                    item.due_at,
                    item.estimated_minutes,
                    request.now,
                    item.category_completion_rate,
                ),
            )
            for item in request.items
        ]
    )


@app.post("/v1/evaluate", response_model=EvaluateResponse, dependencies=[Depends(require_internal_token)])
async def evaluate(
    request: EvaluateRequest,
    llm: Annotated[OpenAIAssistant | None, Depends(get_llm)],
) -> EvaluateResponse:
    if llm is not None:
        try:
            return await llm.evaluate(request)
        except Exception:
            logger.exception("LLM evaluation failed; using rules")
    return evaluate_with_rules(request)


@app.post("/v1/weekly-review", response_model=WeeklyReviewResponse, dependencies=[Depends(require_internal_token)])
async def weekly_review(
    request: WeeklyReviewRequest,
    llm: Annotated[OpenAIAssistant | None, Depends(get_llm)],
) -> WeeklyReviewResponse:
    if llm is not None:
        try:
            return await llm.weekly_review(request)
        except Exception:
            logger.exception("LLM weekly review failed; using rules")
    return weekly_review_with_rules(request)
