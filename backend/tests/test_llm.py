import pytest

from app import llm
from app.documents.mutual_nda import NdaTurn
from tests.fakes import FakeCompletion

MESSAGES = [{"role": "user", "content": "hi"}]


@pytest.fixture(autouse=True)
def api_key(monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "test-key")


def run(monkeypatch, fake: FakeCompletion) -> list:
    monkeypatch.setattr(llm, "completion", fake)
    return list(llm.stream_structured(MESSAGES, NdaTurn))


def test_streams_reply_then_parsed(monkeypatch):
    fake = FakeCompletion({"reply": "Hello there, who are the parties?", "updates": {"purpose": "Talks"}}, size=4)
    events = run(monkeypatch, fake)
    deltas = [e.text for e in events if isinstance(e, llm.TextDelta)]
    assert len(deltas) > 1  # really streamed, not one blob
    assert "".join(deltas) == "Hello there, who are the parties?"
    assert isinstance(events[-1], llm.Parsed)
    assert events[-1].value.updates.purpose == "Talks"


def test_calls_litellm_per_cerebras_skill(monkeypatch):
    fake = FakeCompletion({"reply": "ok", "updates": {}})
    run(monkeypatch, fake)
    (call,) = fake.calls
    assert call["model"] == "openrouter/openai/gpt-oss-120b"
    assert call["response_format"] is NdaTurn
    assert call["reasoning_effort"] == "low"
    assert call["extra_body"] == {
        "provider": {"order": ["cerebras"], "allow_fallbacks": False, "require_parameters": True}
    }
    assert call["stream"] is True
    assert call["messages"] == MESSAGES


def test_code_fenced_output_with_reply_last(monkeypatch):
    fake = FakeCompletion('```json\n{"updates": {"termYears": 2}, "reply": "late reply"}\n```', size=3)
    events = run(monkeypatch, fake)
    assert "".join(e.text for e in events if isinstance(e, llm.TextDelta)) == "late reply"
    assert events[-1].value.updates.termYears == 2


def test_fallback_when_streamer_never_finds_reply(monkeypatch):
    monkeypatch.setattr(llm, "JsonStringFieldStreamer", lambda field: _NeverFinds())
    fake = FakeCompletion({"reply": "whole", "updates": {}})
    events = run(monkeypatch, fake)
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
    fake = FakeCompletion({"reply": "x", "updates": {}})
    with pytest.raises(llm.LlmError, match="not configured"):
        run(monkeypatch, fake)
    assert fake.calls == []
