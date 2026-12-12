import hmac
import logging
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException

from .config import Settings, get_settings
from .llm import OpenAIParser
from .priority import priority_score
from .rules import parse_with_rules
from .schemas import ParsedTask, ParseRequest, PriorityRequest, PriorityResponse

logger = logging.getLogger("taps.ai")

app = FastAPI(title="TaPS AI Service", version="0.1.0")


def require_internal_token(
    settings: Annotated[Settings, Depends(get_settings)],
    x_internal_token: Annotated[str | None, Header()] = None,
) -> None:
    if not x_internal_token or not hmac.compare_digest(x_internal_token, settings.ai_service_token):
        raise HTTPException(status_code=401, detail="invalid internal token")


_parser_cache: dict[tuple[str, str], OpenAIParser] = {}


def get_llm_parser(settings: Annotated[Settings, Depends(get_settings)]) -> OpenAIParser | None:
    if not settings.openai_api_key:
        return None
    key = (settings.openai_api_key, settings.openai_model)
    if key not in _parser_cache:
        _parser_cache[key] = OpenAIParser(
            settings.openai_api_key, settings.openai_model, settings.openai_timeout_seconds
        )
    return _parser_cache[key]


@app.get("/health")
def health(settings: Annotated[Settings, Depends(get_settings)]) -> dict:
    return {"status": "ok", "llm": bool(settings.openai_api_key)}


@app.post("/v1/parse", response_model=ParsedTask, dependencies=[Depends(require_internal_token)])
async def parse(
    request: ParseRequest,
    llm: Annotated[OpenAIParser | None, Depends(get_llm_parser)],
) -> ParsedTask:
    if llm is not None:
        try:
            return await llm.parse(request)
        except Exception:
            logger.exception("LLM parse failed; using rule-based parser")
    return parse_with_rules(request)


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
