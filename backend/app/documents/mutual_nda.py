"""Mutual NDA: its typed fields, prompt section and carry-over mapping.

The NDA keeps the richer typed model from PL-5 (term enums, year counts, ISO dates, nested parties).
Field names match ``NdaValues`` in ``frontend/lib/nda.ts`` so patches apply without mapping. This
module is the single place where NDA values from the LLM are validated; the frontend merges the
validated patch as-is.
"""

import json
from datetime import date
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, Field

from .base import PARTY_KEYS, DocumentSpec, make_turn_model, nonblank_str
from .fields import Text
from .manifest import DocumentDef

MAX_YEARS = 100

Years = Annotated[int, Field(ge=1, le=MAX_YEARS)]


def _real_date(s: str) -> str:
    date.fromisoformat(s)  # rejects e.g. 2026-02-30
    return s


IsoDate = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$"), AfterValidator(_real_date)]


class NdaPartyPatch(BaseModel):
    name: Text | None = None
    title: Text | None = None
    company: Text | None = None
    address: Text | None = None


class NdaPatch(BaseModel):
    purpose: Text | None = None
    effectiveDate: IsoDate | None = None
    termKind: Literal["expires", "continues"] | None = None
    termYears: Years | None = None
    confidentialityKind: Literal["years", "perpetuity"] | None = None
    confidentialityYears: Years | None = None
    governingLaw: Text | None = None
    jurisdiction: Text | None = None
    modifications: Text | None = None
    party1: NdaPartyPatch | None = None
    party2: NdaPartyPatch | None = None


_FIELD_GUIDE = """\
- purpose: how Confidential Information may be used (e.g. "Evaluating a potential partnership").
- effectiveDate: date the NDA takes effect, ISO format YYYY-MM-DD. Already defaults to today.
- termKind: "expires" (NDA ends after termYears) or "continues" (until terminated by a party).
- termYears: whole number of years, 1-100; only meaningful when termKind is "expires".
- confidentialityKind: "years" (protection lasts confidentialityYears after the effective date)
  or "perpetuity" (forever).
- confidentialityYears: whole number of years, 1-100; only meaningful when confidentialityKind is "years".
- governingLaw: the US state whose law governs (e.g. "Delaware").
- jurisdiction: where disputes are heard, city/county and state (e.g. "courts located in New Castle, DE").
- modifications: optional changes to the standard terms; usually empty.
- party1, party2: each has name (person signing), title (their job title), company, and
  address (notice address: email or postal)."""


# What must be filled for the NDA to be complete, in the order to ask (the rest have defaults).
_REQUIRED: tuple[tuple[tuple[str, ...], str], ...] = (
    (("party1", "company"), "What is the first party's company name?"),
    (("party1", "name"), "Who will sign for the first party (name and title)?"),
    (("party2", "company"), "What is the other party's company name?"),
    (("party2", "name"), "Who will sign for the other party (name and title)?"),
    (("governingLaw",), "Which US state's law should govern the NDA (e.g. Delaware)?"),
    (("jurisdiction",), "Where should disputes be heard (e.g. courts located in New Castle, DE)?"),
)


def _get(values: dict[str, Any], path: tuple[str, ...]) -> Any:
    for key in path:
        values = values.get(key) if isinstance(values, dict) else None
    return values


class NdaSpec(DocumentSpec):
    def __init__(self, doc: DocumentDef, doc_ids: Any):
        super().__init__(doc)
        self.turn_model = make_turn_model("NdaTurn", doc_ids, NdaPatch)

    def document_prompt(self, values: dict[str, Any]) -> str:
        return f"""\
Current document: {self.name} (id "{self.id}").
Use "question" to ask about one or two things at a time, in a natural order: the parties, the
purpose, the MNDA term, the confidentiality term, governing law and jurisdiction, then whether they
want any modifications.

Fields ("updates" object):
{_FIELD_GUIDE}

Current field values (empty string means not provided yet):
{json.dumps(values, ensure_ascii=False)}
{self.status_line(values)}

"updates": ONLY the fields the user stated or clearly agreed to in their latest message; set every
other field to null (never to an empty string).
The document is complete when both parties' company and signer name, governing law and
jurisdiction are filled in (counting this turn's updates). Then say in "reply" that the document
is ready to review in the preview and download as a PDF and that they can still ask for changes,
and set "question" to ""."""

    def apply_updates(self, values: dict[str, Any], updates: dict[str, Any]) -> dict[str, Any]:
        merged = {**values, **updates}
        for party in ("party1", "party2"):  # parties merge field by field, like the client
            old, new = values.get(party), updates.get(party)
            if isinstance(old, dict) and isinstance(new, dict):
                merged[party] = {**old, **new}
        return merged

    def next_question(self, values: dict[str, Any]) -> str | None:
        return next((q for path, q in _REQUIRED if not nonblank_str(_get(values, path))), None)

    def export_shared(self, values: dict[str, Any]) -> dict[str, str]:
        out = {
            "governing_law": nonblank_str(values.get("governingLaw")),
            "chosen_courts": nonblank_str(values.get("jurisdiction")),  # NDA "jurisdiction" = courts
        }
        for shared_key, party in zip(PARTY_KEYS, ("party1", "party2")):
            p = values.get(party)
            out[shared_key] = nonblank_str(p.get("company")) if isinstance(p, dict) else None
        return {k: v for k, v in out.items() if v}

    def import_shared(self, shared: dict[str, str], today: date) -> dict[str, Any]:
        out: dict[str, Any] = {"effectiveDate": today.isoformat()}
        if law := shared.get("governing_law"):
            out["governingLaw"] = law
        if courts := shared.get("chosen_courts"):
            out["jurisdiction"] = courts
        for shared_key, party in zip(PARTY_KEYS, ("party1", "party2")):
            if company := shared.get(shared_key):
                out[party] = {"company": company}
        return out
