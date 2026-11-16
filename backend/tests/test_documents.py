from datetime import date

from app.documents import MANIFEST, REGISTRY, ROUTER_TURN, get_spec
from app.documents.base import sanitize_patch
from app.documents.generic import GenericSpec
from app.documents.mutual_nda import NdaPatch, NdaSpec
from app.documents.prompts import build_messages, build_system_prompt

NDA = REGISTRY["mutual-nda"]
CSA = REGISTRY["csa"]
PARTNERSHIP = REGISTRY["partnership-agreement"]
ALL_IDS = [d.id for d in MANIFEST.documents]


def test_registry_has_every_manifest_document():
    assert list(REGISTRY) == ALL_IDS
    assert isinstance(NDA, NdaSpec) and isinstance(CSA, GenericSpec)
    assert get_spec("nope") is None


def test_turn_schemas_put_switch_to_first_and_list_every_document():
    for spec in REGISTRY.values():
        schema = spec.turn_model.model_json_schema()
        assert list(schema["properties"]) == ["switch_to", "reply", "question", "updates"]
        assert set(schema["required"]) == {"switch_to", "reply", "question", "updates"}
    router = ROUTER_TURN.model_json_schema()
    assert list(router["properties"]) == ["switch_to", "reply", "question"]
    assert router["properties"]["switch_to"]["anyOf"][0]["enum"] == ALL_IDS


def test_generic_updates_have_one_text_property_per_field():
    props = CSA.turn_model.model_json_schema()["$defs"]["Patch_csa"]["properties"]
    assert list(props) == [f.key for f in MANIFEST.documents[1].fields]


def test_generic_turn_drops_unknown_blank_and_overlong_updates():
    turn = CSA.turn_model.model_validate(
        {"switch_to": None, "reply": "ok", "question": "", "updates": {"provider": " Acme ", "customer": "", "bogus": "x",
                                                     "dpa": "x" * 2001, "governing_law": None}}
    )
    assert CSA.extract_updates(turn) == {"provider": "Acme"}


def test_nda_turn_keeps_typed_validation():
    turn = NDA.turn_model.model_validate(
        {"switch_to": None, "reply": "ok", "question": "", "updates": {"termYears": 500, "governingLaw": "Delaware",
                                                     "effectiveDate": "2026-02-30", "party1": {"company": ""}}}
    )
    assert NDA.extract_updates(turn) == {"governingLaw": "Delaware"}


def test_sanitize_patch_nested_and_blank():
    raw = {"purpose": "", "party1": {"company": "Acme", "name": 42}, "party2": {"title": " "}, "bogus": 1}
    assert sanitize_patch(NdaPatch, raw) == {"party1": {"company": "Acme"}}


# --- carry-over ------------------------------------------------------------------------------

NDA_VALUES = {
    "purpose": "Talks", "governingLaw": "Delaware", "jurisdiction": "courts in Wilmington, DE",
    "party1": {"name": "Jane", "company": "Acme Inc"}, "party2": {"company": "Beta LLC"},
}


TODAY = date(2026, 11, 16)


def test_nda_to_generic_maps_parties_law_and_courts():
    assert CSA.import_shared(NDA.export_shared(NDA_VALUES), TODAY) == {
        "provider": "Acme Inc", "customer": "Beta LLC", "governing_law": "Delaware",
        "chosen_courts": "courts in Wilmington, DE", "effective_date": "November 16, 2026",
    }


def test_generic_to_generic_keeps_same_named_fields_and_maps_parties_by_position():
    csa_values = {"provider": "Acme", "customer": "Beta", "governing_law": "NY", "general_cap_amount": "$1M",
                  "technical_support": "", "subscription_period": "12 months"}
    assert PARTNERSHIP.import_shared(CSA.export_shared(csa_values), TODAY) == {
        "company": "Acme", "partner": "Beta", "governing_law": "NY", "general_cap_amount": "$1M",
        "effective_date": "November 16, 2026",
    }


def test_carried_effective_date_wins_over_the_default():
    assert CSA.import_shared({"effective_date": "March 1, 2027"}, TODAY) == {"effective_date": "March 1, 2027"}
    assert REGISTRY["sla"].import_shared({}, TODAY) == {}  # the SLA has no effective date


def test_generic_to_nda():
    assert NDA.import_shared(CSA.export_shared({"provider": "Acme", "customer": "Beta", "governing_law": "NY"}), TODAY) == {
        "effectiveDate": "2026-11-16", "governingLaw": "NY", "party1": {"company": "Acme"}, "party2": {"company": "Beta"},
    }


def test_parties_map_by_position_even_when_a_party_name_is_shared():
    # "company" is the 2nd party in the BAA but the 1st in the Partnership Agreement.
    baa = REGISTRY["baa"]
    to_partnership = PARTNERSHIP.import_shared(baa.export_shared({"provider": "Vendor", "company": "Clinic"}), TODAY)
    assert (to_partnership["company"], to_partnership["partner"]) == ("Vendor", "Clinic")
    to_baa = baa.import_shared(PARTNERSHIP.export_shared({"company": "A", "partner": "B"}), TODAY)
    assert (to_baa["provider"], to_baa["company"]) == ("A", "B")


def test_export_ignores_junk_values():
    assert CSA.export_shared({"provider": 5, "customer": "  ", "nope": "x"}) == {}
    assert NDA.export_shared({"party1": "Acme", "governingLaw": None}) == {}


# --- prompts ---------------------------------------------------------------------------------

def test_prompt_lists_catalogue_and_unsupported_rule():
    prompt = build_system_prompt(MANIFEST, None, "2026-11-16")
    for d in MANIFEST.documents:
        assert f'"{d.id}": {d.name}' in prompt
    assert "can't generate" in prompt and "closest document" in prompt
    assert "No document has been chosen yet" in prompt
    assert "2026-11-16" in prompt
    assert '"updates"' not in prompt.split("Respond with a JSON object")[1]  # router turns have no updates


def test_generic_prompt_tracks_progress():
    section = CSA.document_prompt({"provider": "Acme", "customer": "", "dpa": "Not applicable"})
    assert "Cloud Service Agreement" in section
    assert 'Values collected so far: {"provider": "Acme", "dpa": "Not applicable"}' in section
    still_empty = section.split("Still empty: ")[1].splitlines()[0].split(", ")
    assert still_empty[:2] == ["customer", "subscription_period"]
    assert "provider" not in still_empty and "dpa" not in still_empty
    required = section.split("Required fields still empty: ")[1].splitlines()[0]
    assert "technical_support" not in required and "customer" in required
    assert "- dpa (DPA) [optional]:" in section


def test_nda_prompt_and_switched_prompt():
    messages = build_messages(MANIFEST, NDA, {"purpose": "Due diligence"}, [{"role": "user", "content": "hi"}],
                              "2026-11-16", just_switched=True)
    system = messages[0]["content"]
    assert "termKind" in system and '"purpose": "Due diligence"' in system
    assert "The user has just chosen this document" in system
    assert "Only the Mutual NDA is available" not in system
    assert messages[1:] == [{"role": "user", "content": "hi"}]


def test_prompts_require_a_follow_up_question_until_complete():
    prompt = build_system_prompt(MANIFEST, CSA.document_prompt({}), "2026-11-16")
    assert '"reply" (your short,\nplain-text message to the user, no Markdown), then "question", then "updates"' in prompt
    assert "every turn ends with exactly one follow-up question" in prompt
    assert "unless the user must\ndecide something new" in prompt  # e.g. an offer once the doc is complete
    for spec in (CSA, NDA):
        section = spec.document_prompt({})
        assert 'set "question" to ""' in section and "ask if they want to change anything" not in section


def test_document_prompt_states_whether_complete():
    assert "Status: in progress" in CSA.document_prompt({})
    complete = {f.key: "x" for f in CSA.doc.fields}
    assert "Status: COMPLETE" in CSA.document_prompt(complete)
    nda_done = {"party1": {"company": "A", "name": "Ann"}, "party2": {"company": "B", "name": "Bob"},
                "governingLaw": "DE", "jurisdiction": "Wilmington"}
    assert "Status: COMPLETE" in NDA.document_prompt(nda_done)
