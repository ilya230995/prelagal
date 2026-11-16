from app.documents import REGISTRY
from app.documents.followup import MAX_QUESTION_CHARS, ROUTER_QUESTION, follow_up

CSA = REGISTRY["csa"]
NDA = REGISTRY["mutual-nda"]
ALL_CSA = {f.key: "x" for f in CSA.doc.fields}


def test_keeps_the_model_question_while_incomplete():
    assert follow_up(CSA, {}, {}, "Who is the customer?", "Noted.") == "Who is the customer?"


def test_whitespace_is_normalised():
    assert follow_up(CSA, {}, {}, "  Who is\n the   customer? ", "Noted.") == "Who is the customer?"


def test_empty_question_falls_back_to_the_next_missing_field():
    assert follow_up(CSA, {"provider": "Acme"}, {}, "  ", "Noted.").startswith("What should the Customer be?")


def test_optional_fields_are_asked_about_too():
    values = {**ALL_CSA, "technical_support": ""}
    assert follow_up(CSA, values, {}, "", "ok").startswith("Would you like to include Technical Support?")
    assert "Optional." not in follow_up(CSA, values, {}, "", "ok")


def test_not_applicable_counts_as_answered():
    assert follow_up(CSA, {**ALL_CSA, "dpa": "Not applicable"}, {}, "", "ok") == ""


def test_complete_document_has_no_fallback_but_keeps_a_deliberate_question():
    assert follow_up(CSA, ALL_CSA, {}, "", "Done.") == ""
    offer = "Would you like a Partnership Agreement instead?"
    assert follow_up(CSA, ALL_CSA, {}, offer, "We can't draft leases.") == offer


def test_completion_counts_this_turns_updates():
    values = {k: v for k, v in ALL_CSA.items() if k != "governing_law"}
    assert follow_up(CSA, values, {}, "", "ok") != ""
    assert follow_up(CSA, values, {"governing_law": "NY"}, "", "ok") == ""


def test_nda_merges_party_updates_field_by_field():
    values = {"party1": {"company": "A"}, "party2": {"company": "B", "name": "Bob"},
              "governingLaw": "DE", "jurisdiction": "Wilmington"}
    assert follow_up(NDA, values, {}, "", "ok") == "Who will sign for the first party (name and title)?"
    assert follow_up(NDA, values, {"party1": {"name": "Ann"}}, "", "ok") == ""


def test_router_always_asks():
    assert follow_up(None, {}, {}, "", "Hi!") == ROUTER_QUESTION
    assert follow_up(None, {}, {}, "Pilot or CSA?", "Hi!") == "Pilot or CSA?"


def test_question_already_at_the_end_of_the_reply_is_not_repeated():
    assert follow_up(CSA, {}, {}, "Who is the customer?", "Noted. Who is the  customer?") == ""


def test_long_questions_are_capped():
    assert len(follow_up(CSA, {}, {}, "x" * 2000, "ok")) == MAX_QUESTION_CHARS
