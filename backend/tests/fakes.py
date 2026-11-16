"""Test doubles for litellm's streaming ``completion``."""

import json
from types import SimpleNamespace
from typing import Any


def chunk(content: str | None) -> SimpleNamespace:
    return SimpleNamespace(choices=[SimpleNamespace(delta=SimpleNamespace(content=content))])


class FakeStream:
    """Iterable of chunks with ``close()``, like litellm's stream wrapper."""

    def __init__(self, text: str, size: int):
        self.text, self.size = text, size
        self.closed = False
        self.chunks_sent = 0

    def __iter__(self):
        yield chunk(None)  # e.g. a reasoning-only or role-only delta
        yield SimpleNamespace(choices=[])  # e.g. a trailing usage chunk
        for i in range(0, len(self.text), self.size):
            if self.closed:
                return
            self.chunks_sent += 1
            yield chunk(self.text[i : i + self.size])

    def close(self):
        self.closed = True


class FakeCompletion:
    """Replaces ``app.llm.completion``: records each call and streams the next scripted response
    in small pieces. Pass several responses for several calls (e.g. a document switch re-run)."""

    def __init__(self, *responses: str | dict[str, Any], size: int = 5, error: Exception | None = None):
        self.responses = [json.dumps(r) if isinstance(r, dict) else r for r in responses] or [""]
        self.size = size
        self.error = error
        self.calls: list[dict[str, Any]] = []
        self.streams: list[FakeStream] = []

    def __call__(self, **kwargs: Any) -> FakeStream:
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        text = self.responses[min(len(self.calls), len(self.responses)) - 1]
        stream = FakeStream(text, self.size)
        self.streams.append(stream)
        return stream
