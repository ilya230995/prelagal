"""Generic documents: every field is free text, defined by the manifest (see placeholders.py)."""

import json
from datetime import date
from typing import Any

from pydantic import create_model

from .base import PARTY_KEYS, DocumentSpec, make_turn_model, nonblank_str
from .fields import Text
from .manifest import DocumentDef

NOT_APPLICABLE = "Not applicable"


class GenericSpec(DocumentSpec):
    def __init__(self, doc: DocumentDef, doc_ids: Any):
        super().__init__(doc)
        self.keys = [f.key for f in doc.fields]
        slug = doc.id.replace("-", "_")
        patch = create_model(f"Patch_{slug}", **{k: (Text | None, None) for k in self.keys})
        self.turn_model = make_turn_model(f"Turn_{slug}", doc_ids, patch)

    def _known(self, values: dict[str, Any]) -> dict[str, str]:
        return {k: v for k in self.keys if (v := nonblank_str(values.get(k)))}

    def document_prompt(self, values: dict[str, Any]) -> str:
        filled = self._known(values)
        guide = "\n".join(
            f"- {f.key} ({f.name}){' [optional]' if f.optional else ''}: {f.hint}" for f in self.doc.fields
        )
        missing = [f.key for f in self.doc.fields if f.key not in filled]
        required_missing = [f.key for f in self.doc.fields if f.key not in filled and not f.optional]
        return f"""\
Current document: {self.name} (id "{self.id}"). {self.doc.description}
The parties are {" and ".join(self.doc.parties)}.

Fields ("updates" object; every value is plain text), in the order to ask about them:
{guide}

Values collected so far: {json.dumps(filled, ensure_ascii=False)}
Still empty: {", ".join(missing) or "nothing"}
Required fields still empty: {", ".join(required_missing) or "none"}

Guide the user through the empty fields in the order listed, asking about 2-3 related fields per turn,
and keep them oriented on long documents (e.g. "Next, liability terms"). For each optional field,
ask once whether they want it; if they don't, record the value "{NOT_APPLICABLE}". If the user is
unsure, explain the field briefly and suggest the common choice from the hint, but never invent
names, amounts or other facts. Write values the way they should read in the agreement (e.g. dates
as "January 1, 2027").
"updates": ONLY the fields the user stated or clearly agreed to in their latest message; set every
other field to null (never to an empty string).
When no required fields are empty, summarise the key terms briefly, tell the user the document is
ready to review in the preview and download as a PDF, and ask if they want to change anything."""

    def export_shared(self, values: dict[str, Any]) -> dict[str, str]:
        shared = self._known(values)
        for shared_key, party_key in zip(PARTY_KEYS, self.doc.parties):
            if party_key in shared:
                shared[shared_key] = shared[party_key]
        return shared

    def import_shared(self, shared: dict[str, str], today: date) -> dict[str, Any]:
        # Same-named fields carry over as-is, except the parties: those map by position (first party
        # to first party), because the same name can sit on different sides in different documents
        # (e.g. "company" is the second party in the BAA but the first in the Partnership Agreement).
        parties = set(self.doc.parties)
        values = {k: v for k, v in self._known(shared).items() if k not in parties}
        for shared_key, party_key in zip(PARTY_KEYS, self.doc.parties):
            if name := nonblank_str(shared.get(shared_key)):
                values[party_key] = name
        if "effective_date" in self.keys and "effective_date" not in values:
            values["effective_date"] = f"{today:%B} {today.day}, {today.year}"  # e.g. "November 16, 2026"
        return values
