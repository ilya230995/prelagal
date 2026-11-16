from app.documents import REGISTRY, get_spec
from app.documents.base import sanitize_patch
from app.documents.mutual_nda import NdaPatch, NdaTurn, build_system_prompt


def test_sanitize_keeps_valid_drops_invalid_and_unknown():
    raw = {
        "purpose": "Partnership talks",
        "termYears": 0,
        "confidentialityYears": 5,
        "termKind": "forever",
        "confidentialityKind": "perpetuity",
        "effectiveDate": "next week",
        "governingLaw": None,
        "bogus": "x",
        "party1": {"company": "Acme", "name": 42, "extra": "y"},
        "party2": {"title": None},
    }
    assert sanitize_patch(NdaPatch, raw) == {
        "purpose": "Partnership talks",
        "confidentialityYears": 5,
        "confidentialityKind": "perpetuity",
        "party1": {"company": "Acme"},
    }


def test_sanitize_drops_blank_strings_so_existing_values_survive():
    raw = {"purpose": "", "governingLaw": "   ", "party1": {"company": "", "name": " Ann "}, "party2": {"title": ""}}
    assert sanitize_patch(NdaPatch, raw) == {"party1": {"name": "Ann"}}


def test_sanitize_rejects_impossible_dates_and_overlong_text():
    assert sanitize_patch(NdaPatch, {"effectiveDate": "2026-02-30"}) == {}
    assert sanitize_patch(NdaPatch, {"effectiveDate": "2028-02-29"}) == {"effectiveDate": "2028-02-29"}
    assert sanitize_patch(NdaPatch, {"modifications": "x" * 2001}) == {}


def test_sanitize_non_dict_is_empty():
    assert sanitize_patch(NdaPatch, None) == {}
    assert sanitize_patch(NdaPatch, ["a"]) == {}
    assert sanitize_patch(NdaPatch, {"party1": "Acme"}) == {}


def test_turn_survives_one_bad_field():
    turn = NdaTurn.model_validate_json(
        '{"reply": "ok", "updates": {"termYears": 500, "governingLaw": "Delaware", "effectiveDate": "2026-12-01"}}'
    )
    assert turn.updates.model_dump(exclude_none=True) == {"governingLaw": "Delaware", "effectiveDate": "2026-12-01"}


def test_turn_schema_puts_reply_first():
    assert list(NdaTurn.model_json_schema()["properties"]) == ["reply", "updates"]


def test_prompt_includes_today_and_current_values():
    prompt = build_system_prompt({"purpose": "Due diligence", "party1": {"company": "Zürich AG"}}, "2026-11-16")
    assert "2026-11-16" in prompt
    assert '"purpose": "Due diligence"' in prompt
    assert "Zürich AG" in prompt


def test_registry():
    assert list(REGISTRY) == ["mutual-nda"]
    assert get_spec("mutual-nda").turn_model is NdaTurn
    assert get_spec("nope") is None
