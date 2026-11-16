"""The follow-up question after each assistant turn.

Until the document is complete, every turn ends with a question for the user's next step. The model
writes it in the turn's ``question`` field; the server guarantees it, because it knows (from the
values after this turn's updates) whether the document is complete:

- incomplete and the model wrote none -> ask for the next missing field (``next_question``);
- complete -> no fallback; the model's question is kept only if it wrote one (it is told to leave it
  empty unless the user must decide something new, e.g. accept a different document it offered);
- the model already ended its reply with the question -> don't show it twice.
"""

from typing import Any

from .base import DocumentSpec

ROUTER_QUESTION = "Which document would you like to draft?"
MAX_QUESTION_CHARS = 500


def _squash(text: str) -> str:
    return " ".join(text.split())


def follow_up(
    spec: DocumentSpec | None, values: dict[str, Any], updates: dict[str, Any], question: str, reply: str
) -> str:
    """The question to show after this turn, or "" when none is due."""
    if spec is None:
        fallback: str | None = ROUTER_QUESTION  # no document chosen yet: never complete
    else:
        fallback = spec.next_question(spec.apply_updates(values, updates))
    q = _squash(question)
    if not q:
        return fallback or ""
    if _squash(reply).endswith(q):
        return ""
    return q[:MAX_QUESTION_CHARS]
