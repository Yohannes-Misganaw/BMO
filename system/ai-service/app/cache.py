import hashlib
import json
import time
from collections import OrderedDict

MAX_ANSWERS = 1000
KEEP_SECONDS = 60 * 60


class AnswerCache:
    def __init__(self, max_answers: int = MAX_ANSWERS, keep_seconds: float = KEEP_SECONDS) -> None:
        self._answers: OrderedDict[str, tuple[float, dict]] = OrderedDict()
        self._max_answers = max_answers
        self._keep_seconds = keep_seconds

    @staticmethod
    def key(kind: str, payload: dict) -> str:
        return hashlib.sha256(json.dumps([kind, payload], sort_keys=True).encode()).hexdigest()

    def get(self, key: str) -> dict | None:
        saved = self._answers.get(key)
        if saved is None:
            return None
        saved_at, answer = saved
        if time.monotonic() - saved_at > self._keep_seconds:
            del self._answers[key]
            return None
        self._answers.move_to_end(key)
        return answer

    def put(self, key: str, answer: dict) -> None:
        self._answers[key] = (time.monotonic(), answer)
        self._answers.move_to_end(key)
        while len(self._answers) > self._max_answers:
            self._answers.popitem(last=False)
