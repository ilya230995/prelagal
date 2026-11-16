"""Test doubles for litellm's streaming ``completion``."""

import json
from types import SimpleNamespace
from typing import Any


def chunk(content: str | None) -> SimpleNamespace:
    return SimpleNamespace(choices=[SimpleNamespace(delta=SimpleNamespace(content=content))])


class FakeCompletion:
    """Replaces ``app.llm.completion``: records the call and streams ``text`` in small pieces."""

    def __init__(self, text: str | dict[str, Any] = "", size: int = 5, error: Exception | None = None):
        self.text = json.dumps(text) if isinstance(text, dict) else text
        self.size = size
        self.error = error
        self.calls: list[dict[str, Any]] = []

    def __call__(self, **kwargs: Any):
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return self._stream()

    def _stream(self):
        yield chunk(None)  # e.g. a reasoning-only or role-only delta
        yield SimpleNamespace(choices=[])  # e.g. a trailing usage chunk
        for i in range(0, len(self.text), self.size):
            yield chunk(self.text[i : i + self.size])
