from contextvars import ContextVar

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

USAGE_HEADER = "x-openai-usage"

_usage: ContextVar[dict[str, int] | None] = ContextVar("openai_usage", default=None)


def add_usage(prompt_tokens: int, completion_tokens: int) -> None:
    usage = _usage.get()
    if usage is not None:
        usage["prompt"] = usage.get("prompt", 0) + prompt_tokens
        usage["completion"] = usage.get("completion", 0) + completion_tokens


class UsageHeaderMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        usage: dict[str, int] = {}
        token = _usage.set(usage)

        async def send_with_usage(message: Message) -> None:
            if message["type"] == "http.response.start" and usage:
                MutableHeaders(scope=message)[USAGE_HEADER] = f"{usage['prompt']},{usage['completion']}"
            await send(message)

        try:
            await self.app(scope, receive, send_with_usage)
        finally:
            _usage.reset(token)
