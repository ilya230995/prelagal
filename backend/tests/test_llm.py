import pytest
from pydantic import BaseModel

from app import llm
from tests.fakes import FakeCompletion

MESSAGES = [{"role": "user", "content": "hi"}]


class Patch(BaseModel):
    purpose: str | None = None
    termYears: int | None = None


class Turn(BaseModel):
    switch_to: str | None
    reply: str
    updates: Patch


@pytest.fixture(autouse=True)
def api_key(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")


def run(monkeypatch, fake: FakeCompletion, **kwargs) -> list:
    monkeypatch.setattr(llm, "completion", fake)
    return list(llm.stream_structured(MESSAGES, Turn, **kwargs))


def turn(reply="ok", switch_to=None, **updates):
    return {"switch_to": switch_to, "reply": reply, "updates": updates}


def test_streams_reply_then_parsed(monkeypatch):
    fake = FakeCompletion(turn("Hello there, who are the parties?", purpose="Talks"), size=4)
    events = run(monkeypatch, fake)
    deltas = [e.text for e in events if isinstance(e, llm.TextDelta)]
    assert len(deltas) > 1  # really streamed, not one blob
    assert "".join(deltas) == "Hello there, who are the parties?"
    assert isinstance(events[-1], llm.Parsed)
    assert events[-1].value.updates.purpose == "Talks"
    assert not any(isinstance(e, llm.FirstField) for e in events)  # no gate requested


def test_calls_litellm_per_cerebras_skill(monkeypatch):
    fake = FakeCompletion(turn())
    run(monkeypatch, fake)
    (call,) = fake.calls
    assert call["model"] == "openrouter/openai/gpt-oss-120b"
    assert call["response_format"] is Turn
    assert call["reasoning_effort"] == "low"
    assert call["extra_body"] == {
        "provider": {"order": ["cerebras"], "allow_fallbacks": False, "require_parameters": True}
    }
    assert call["stream"] is True
    assert call["messages"] == MESSAGES


@pytest.mark.parametrize("value", [None, "csa"])
def test_gate_field_is_reported_once_before_any_reply(monkeypatch, value):
    events = run(monkeypatch, FakeCompletion(turn("Long reply text here", switch_to=value), size=3), gate_field="switch_to")
    gates = [i for i, e in enumerate(events) if isinstance(e, llm.FirstField)]
    first_delta = next(i for i, e in enumerate(events) if isinstance(e, llm.TextDelta))
    assert len(gates) == 1 and gates[0] < first_delta
    assert events[gates[0]].value == value


def test_stopping_early_closes_the_upstream_stream(monkeypatch):
    fake = FakeCompletion(turn("x" * 200, switch_to="csa"), size=3)
    monkeypatch.setattr(llm, "completion", fake)
    gen = llm.stream_structured(MESSAGES, Turn, gate_field="switch_to")
    assert isinstance(next(e for e in gen if isinstance(e, llm.FirstField)), llm.FirstField)
    gen.close()
    (stream,) = fake.streams
    assert stream.closed
    assert stream.chunks_sent < 20  # stopped long before the 200-char reply was generated


def test_stream_is_closed_after_normal_completion(monkeypatch):
    fake = FakeCompletion(turn())
    run(monkeypatch, fake)
    assert fake.streams[0].closed


def test_code_fenced_output_with_reply_last(monkeypatch):
    fake = FakeCompletion('```json\n{"updates": {"termYears": 2}, "switch_to": null, "reply": "late reply"}\n```', size=3)
    events = run(monkeypatch, fake)
    assert "".join(e.text for e in events if isinstance(e, llm.TextDelta)) == "late reply"
    assert events[-1].value.updates.termYears == 2


def test_fallback_when_streamer_never_finds_reply(monkeypatch):
    monkeypatch.setattr(llm, "JsonStringFieldStreamer", lambda field: _NeverFinds())
    events = run(monkeypatch, FakeCompletion(turn("whole")))
    assert [e.text for e in events if isinstance(e, llm.TextDelta)] == ["whole"]


class _NeverFinds:
    found = False

    def feed(self, chunk: str) -> str:
        return ""


def test_invalid_json_raises_safe_error(monkeypatch):
    with pytest.raises(llm.LlmError) as exc:
        run(monkeypatch, FakeCompletion('{"reply": "half'))
    assert "unexpected response" in str(exc.value)


def test_provider_error_is_wrapped_without_details(monkeypatch):
    with pytest.raises(llm.LlmError) as exc:
        run(monkeypatch, FakeCompletion(error=RuntimeError("secret provider detail")))
    assert "secret" not in str(exc.value)


def test_missing_api_key(monkeypatch):
    monkeypatch.delenv("OPENROUTER_API_KEY")
    fake = FakeCompletion(turn())
    with pytest.raises(llm.LlmError, match="not configured"):
        run(monkeypatch, fake)
    assert fake.calls == []
