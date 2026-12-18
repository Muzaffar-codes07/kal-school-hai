"""Regression tests for the two bugs found in the review of PR #2.

1. `value` was never compared with the quoted sentence, so "hybrid" could be exported as IN_PERSON.
2. Any text was accepted as `topic`, so a typo removed a fact from the export without an error.
"""

import json

import pytest
from conftest import (
    NOTE,
    PDFS,
    REVIEWER,
    URLS,
    extract_fixture,
    fact,
    fixture_document,
    review_carried,
    settle_scope,
)
from mock_api import running_mock

from ingest.api_client import NoticeApi
from ingest.contract import TOPICS
from ingest.models import VOCABULARY
from ingest.parser import RULES, RuleBasedExtractor
from ingest.review import export, main, parse_assignments, publish, review_fact, submit
from ingest.store import ingest_notice
from ingest.validator import DraftInvalidError, check_against_source, errors, parse_draft


def edit_file(store, notice_id, fact_id, **changes):
    """Change the saved JSON by hand, as a person or another program could."""
    path = store.draft_path(notice_id)
    raw = json.loads(path.read_text())
    next(item for item in raw["facts"] if item["factId"] == fact_id).update(changes)
    path.write_text(json.dumps(raw))


def problems(document, raw):
    return {(i.code, i.path) for i in errors(check_against_source(parse_draft(raw), document))}


# --- bug 1: a wrong value ---


def test_reported_case_is_refused(store, drafts, monkeypatch, capsys):
    """The exact steps from the review: S18-F01 says "hybrid mode", so OFFLINE is refused."""
    monkeypatch.setenv("KSH_REVIEWERS", REVIEWER)
    before = store.draft_path("S18").read_bytes()
    command = ["correct", "S18", "S18-F01", "--set", "value=OFFLINE", "--reviewer", REVIEWER]
    assert main(["--data-dir", str(store.data_dir), *command, "--note", "x"]) == 1
    message = capsys.readouterr().err
    assert "S18-F01.value: 'OFFLINE' is not supported by the sentence" in message
    assert "it reads as class_mode = HYBRID" in message
    assert store.draft_path("S18").read_bytes() == before


def test_wrong_value_in_the_file_never_reaches_the_api(store, drafts):
    for notice_id in ("S18", "S20"):
        settle_scope(store, notice_id)
        review_carried(store, notice_id)
    with running_mock() as (server, url):
        edit_file(store, "S18", "S18-F01", value="OFFLINE")
        for step in (submit, publish):
            with pytest.raises(DraftInvalidError, match="S18-F01.value"):
                step(store, NoticeApi(url), "S18")
        assert server.calls == []


def test_wrong_value_from_an_extractor_is_refused(store):
    class Misreading(RuleBasedExtractor):  # TEST FIXTURE: stands in for a wrong AI answer
        def extract(self, document, notice_id):
            draft = super().extract(document, notice_id)
            draft.facts[0].value = "OFFLINE"
            return draft

    with pytest.raises(DraftInvalidError, match="S18-F01.value"):
        ingest_notice(store, Misreading(), "S18", PDFS["S18"], URLS["S18"])
    assert not store.draft_path("S18").exists()


@pytest.mark.parametrize("notice_id", ["S18", "S20"])
def test_no_fact_accepts_any_other_reading(store, drafts, notice_id):
    """Every fact, with every other topic and value that exists."""
    document, tried = store.document(drafts[notice_id]), 0
    for item in drafts[notice_id].facts:
        for topic, (category, values) in VOCABULARY.items():
            for value in values - ({item.value} if topic == item.topic else set()):
                raw = drafts[notice_id].model_dump(mode="json")
                changed = next(f for f in raw["facts"] if f["factId"] == item.factId)
                changed.update(topic=topic, category=category, value=value)
                try:
                    assert problems(document, raw), (item.factId, topic, value)
                except DraftInvalidError:
                    pass
                tried += 1
    assert tried == len(drafts[notice_id].facts) * (sum(len(v) for _, v in VOCABULARY.values()) - 1)


# --- bug 2: a wrong topic, or a fact that disappears ---


def test_typo_in_topic_is_refused_by_correct(store, drafts):
    before = store.draft_path("S20").read_bytes()
    with pytest.raises(DraftInvalidError, match="S20-F12.topic: 'typo' is not allowed"):
        changes = parse_assignments(["topic=typo"])
        review_fact(store, "S20", "S20-F12", REVIEWER, "corrected", NOTE, changes)
    assert store.draft_path("S20").read_bytes() == before


def test_typo_in_topic_stops_the_export(store, drafts):
    settle_scope(store, "S20")
    edit_file(store, "S20", "S20-F12", topic="typo")
    with pytest.raises(DraftInvalidError, match="S20-F12.topic"):
        export(store, "S20")


def test_valid_topic_that_does_not_fit_stops_the_export(store, drafts):
    settle_scope(store, "S20")
    wrong = {"topic": "unit_test_preparation", "value": "PREPARE_WELL", "previousDates": []}
    edit_file(store, "S20", "S20-F12", **wrong, eventDate=None)
    with pytest.raises(DraftInvalidError, match="S20-F12.topic: 'unit_test_preparation'"):
        export(store, "S20")


@pytest.mark.parametrize("fact_id", ["S20-F01", "S20-F06", "S20-F12"])
def test_deleted_fact_stops_the_export(store, drafts, fact_id):
    settle_scope(store, "S20")
    path = store.draft_path("S20")
    raw = json.loads(path.read_text())
    gone = next(item for item in raw["facts"] if item["factId"] == fact_id)
    raw["facts"].remove(gone)
    path.write_text(json.dumps(raw))
    with pytest.raises(DraftInvalidError, match=f"no fact says {gone['topic']}.*fact_missing"):
        export(store, "S20")


def test_vocabulary_rules_and_contract_agree():
    readable = {(rule.topic, rule.category, rule.value) for rule in RULES}
    assert readable == {(t, c, value) for t, (c, values) in VOCABULARY.items() for value in values}
    for topic, (_, mapping) in TOPICS.items():
        assert set(mapping) == VOCABULARY[topic][1]


# --- the same gap in other fields ---


@pytest.mark.parametrize(
    ("value", "change", "code"),
    [
        # 21 January is printed in the sentence, but as a date the test was moved FROM.
        ("RESCHEDULED", "eventDate=2026-01-21", "date_not_in_evidence"),
        ("RESCHEDULED", "previousDates=2026-01-19", "date_not_in_evidence"),
        ("OFFLINE", "grade=VI,VII", "grade_not_in_evidence"),
        ("OFFLINE", "effectiveDate=2026-01-20", "date_not_in_evidence"),
        ("HYBRID", "effectiveUntil=null", "effectiveUntil_not_in_evidence"),
    ],
)
def test_reviewer_cannot_contradict_what_is_printed(store, drafts, value, change, code):
    target = fact(drafts["S20"], value).factId
    with pytest.raises(DraftInvalidError, match=f"{target}.*{code}"):
        changes = parse_assignments([change])
        review_fact(store, "S20", target, REVIEWER, "corrected", NOTE, changes)


def test_open_question_cannot_be_dropped(store, drafts):
    raw = drafts["S20"].model_dump(mode="json")
    test = next(item for item in raw["facts"] if item["value"] == "RESCHEDULED")
    test.update(openQuestions=[], reviewStatus="draft")
    document = store.document(drafts["S20"])
    assert problems(document, raw) == {("question_removed", "S20-F12.openQuestions")}


def test_quote_must_be_a_whole_sentence(store, drafts):
    raw = drafts["S20"].model_dump(mode="json")
    raw["facts"][1]["evidence"] = "Nursery to V will continue in hybrid mode"
    document = store.document(drafts["S20"])
    assert ("evidence_not_a_sentence", "S20-F02.evidence") in problems(document, raw)


@pytest.mark.parametrize(
    "sentence",
    [
        "All classes from VI to IX will not be held in offline mode.",
        "The classes VI to IX will be in offline mode and classes I to V in hybrid mode.",
    ],
)
def test_sentence_with_an_uncertain_reading_cannot_pass_as_settled(sentence):
    draft, document = extract_fixture(sentence), fixture_document(sentence)
    assert all(item.reviewStatus == "needs_review" for item in draft.facts)
    assert errors(check_against_source(draft, document)) == []
    draft.facts[0].reviewStatus = "reviewed"
    codes = {issue.code for issue in errors(check_against_source(draft, document))}
    assert codes == {"value_uncertain"}
