"""No contradictory date may reach a parent's plan, and no unknown date may be made up."""

import json
from datetime import date

import pytest
from conftest import (
    NOTE,
    REVIEWER,
    extract_fixture,
    fact,
    fixture_document,
    review_carried,
    settle_scope,
)
from mock_api import running_mock

from ingest.api_client import NoticeApi
from ingest.contract import REPLAY_WINDOW, TOPICS, ContractError
from ingest.parser import read_end_date
from ingest.review import export, main, parse_assignments, publish, review_fact, submit
from ingest.validator import DraftInvalidError, check_against_source, errors


def correct(store, fact_id, *changes):
    changes = parse_assignments(list(changes))
    return review_fact(store, "S20", fact_id, REVIEWER, "corrected", NOTE, changes)


def clause(store, clause_id):
    return next(c for c in export(store, "S20")[1]["clauses"] if c["id"] == clause_id)


def found(draft, document):
    return {(i.code, i.path) for i in errors(check_against_source(draft, document))}


# --- start and end ---


@pytest.mark.parametrize("end", ["2026-01-22", "till January 22, 2026"])
def test_bus_cannot_start_after_it_ends(store, drafts, end):
    before = store.draft_path("S20").read_bytes()
    with pytest.raises(DraftInvalidError, match=r"S20-F06\.effectiveDate: starts on 2026-01-25"):
        correct(store, "S20-F06", "effectiveDate=2026-01-25", f"effectiveUntil={end}")
    assert store.draft_path("S20").read_bytes() == before


@pytest.mark.parametrize("fact_id", ["S20-F06", "S20-F12"])
def test_reported_case_never_reaches_the_api(store, drafts, fact_id):
    """The steps from the review of PR #2. The end is missing, so the replay window supplies it."""
    settle_scope(store, "S20")
    edit = json.loads(store.draft_path("S20").read_text())
    target = next(item for item in edit["facts"] if item["factId"] == fact_id)
    if fact_id == "S20-F12":  # a later start also contradicts its own test date
        with pytest.raises(DraftInvalidError, match=r"S20-F12\.eventDate: the test on 2026-01-22"):
            correct(store, fact_id, "effectiveDate=2026-01-25")
        target["effectiveDate"] = "2026-01-25"
        store.draft_path("S20").write_text(json.dumps(edit))
        expected = (DraftInvalidError, r"S20-F12\.eventDate")
    else:
        correct(store, fact_id, "effectiveDate=2026-01-25")
        review_carried(store, "S20")
        expected = (ContractError, r"S20-F06\.effectiveDate: .* 2026-01-25 through 2026-01-22")
    with running_mock() as (server, url):
        for step in (submit, publish):
            with pytest.raises(expected[0], match=expected[1]):
                step(store, NoticeApi(url), "S20")
        assert server.calls == []


@pytest.mark.parametrize(
    ("start", "end"),
    [("2026-01-21", "2026-01-21"), ("2026-01-21", "2026-01-22"), ("2026-01-25", "2026-01-30")],
)
def test_equal_and_chronological_dates_are_exported_as_given(store, drafts, start, end):
    """The last case shows that 22 January is not forced on a fact with its own dates."""
    settle_scope(store, "S20")
    correct(store, "S20-F06", f"effectiveDate={start}", f"effectiveUntil={end}")
    bus = clause(store, "S20-transport")
    assert (bus["from"], bus["through"]) == (start, end)


def test_end_before_the_replay_window_is_refused(store, drafts):
    settle_scope(store, "S20")
    correct(store, "S20-F06", "effectiveUntil=2026-01-20")
    with pytest.raises(ContractError, match=r"S20-F06\.effectiveUntil: .* never apply"):
        export(store, "S20")


def test_facts_outside_the_export_have_no_replay_deadline(store, drafts):
    settle_scope(store, "S20")
    uniform = fact(drafts["S20"], "WEAR_WINTER_UNIFORM").factId
    correct(store, uniform, "effectiveDate=2026-01-25")
    assert len(export(store, "S20")[1]["clauses"]) == 5


# --- the replay window is the team's policy, not the school's ---


def test_no_record_gives_the_window_as_a_school_date(drafts):
    for draft in drafts.values():
        for item in draft.facts:
            assert item.effectiveUntil in (None, "until further notice", "till further notice")


def test_window_is_one_setting_and_changes_nothing_else(store, drafts, monkeypatch):
    """With a later window the same record exports, so 22 January is not fixed anywhere else."""
    settle_scope(store, "S20")
    correct(store, "S20-F06", "effectiveDate=2026-01-25")
    with pytest.raises(ContractError, match="through 2026-01-22 is our replay window, not the not"):
        export(store, "S20")
    record = store.draft_path("S20").read_bytes()
    monkeypatch.setitem(REPLAY_WINDOW, "S20", (date(2026, 1, 21), date(2026, 1, 31)))
    clauses = export(store, "S20")[1]["clauses"]
    assert {item["through"] for item in clauses} == {"2026-01-31"}
    assert clause(store, "S20-transport")["from"] == "2026-01-25"
    assert clause(store, "S20-exam")["newDate"] == "2026-01-22"
    assert store.draft_path("S20").read_bytes() == record


def test_later_dates_are_kept_in_the_record_without_an_error(store, drafts):
    for item in drafts["S20"].facts:
        if item.topic in TOPICS and item.effectiveDate is None and item.eventDate is None:
            correct(store, item.factId, "effectiveDate=2026-02-10")
    draft = store.load("S20")
    assert found(draft, store.document(draft)) == set()


def test_export_says_which_dates_are_the_teams(store, drafts, capsys):
    settle_scope(store, "S20")
    correct(store, "S20-F06", "effectiveDate=2026-01-21", "effectiveUntil=2026-01-22")
    assert main(["--data-dir", str(store.data_dir), "export", "S20"]) == 0
    note = capsys.readouterr().err.splitlines()[-1]
    assert note.startswith("replay window dates, not from the notice: S20-F01 through 2026-01-22,")
    assert "S20-F02 from 2026-01-21 and through 2026-01-22" in note
    assert "S20-F06" not in note


# --- unknown dates ---


def test_unknown_dates_stay_null(store, drafts):
    settle_scope(store, "S20")
    draft = store.load("S20")
    assert found(draft, store.document(draft)) == set()
    bus, junior = fact(draft, "REGULAR_TIMINGS"), fact(draft, "HYBRID")
    assert (bus.effectiveDate, bus.effectiveUntil, bus.eventDate) == (None, None, None)
    assert (junior.effectiveDate, junior.effectiveUntil) == (None, "till further notice")
    export(store, "S20")
    assert store.load("S20") == draft


def test_only_one_known_date_is_not_compared(store, drafts):
    correct(store, "S20-F06", "effectiveDate=2026-01-25")
    assert fact(store.load("S20"), "REGULAR_TIMINGS").effectiveUntil is None
    correct(store, "S20-F05", "effectiveUntil=2026-01-21")
    assert fact(store.load("S20"), "REQUESTED_TO_SEND_WARDS").effectiveDate is None


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        (None, None),
        ("until further notice", None),
        ("2026-01-22", date(2026, 1, 22)),
        ("till Thursday, January 22, 2026", date(2026, 1, 22)),
    ],
)
def test_end_date_is_read(text, expected):
    assert read_end_date(text) == expected


@pytest.mark.parametrize(
    "text",
    ["22/01/2026", "till January 22", "till January", "2026-02-30", "2026-01-21 or 2026-01-22"],
)
def test_unclear_end_date_is_refused_not_ignored(store, drafts, text):
    with pytest.raises(ValueError):
        read_end_date(text)
    with pytest.raises(DraftInvalidError, match=r"S20-F06\.effectiveUntil"):
        correct(store, "S20-F06", f"effectiveUntil={text}")


# --- test dates ---


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ("effectiveDate=2026-01-23", "before the fact starts to apply on 2026-01-23"),
        ("effectiveUntil=2026-01-21", "after the fact stops applying on 2026-01-21"),
    ],
)
def test_test_date_outside_its_own_validity_is_refused(store, drafts, change, message):
    with pytest.raises(DraftInvalidError, match=rf"S20-F12\.eventDate: .*{message}"):
        correct(store, "S20-F12", change)


def test_test_date_on_the_edges_of_its_validity_is_allowed(store, drafts):
    settle_scope(store, "S20")
    correct(store, "S20-F12", "effectiveDate=2026-01-22", "effectiveUntil=2026-01-22")
    exam = clause(store, "S20-exam")
    assert (exam["from"], exam["newDate"], exam["through"]) == ("2026-01-22",) * 3


def test_pending_test_cannot_carry_a_date(store, drafts):
    settle_scope(store, "S18")
    changes = parse_assignments(["eventDate=2026-01-22"])
    review_fact(store, "S18", "S18-F04", REVIEWER, "corrected", NOTE, changes)
    with pytest.raises(ContractError, match=r"S18-F04\.eventDate: .* no date is known"):
        export(store, "S18")


# --- dates printed in other notices (invented wording) ---


def test_printed_end_date_is_kept():
    sentence = "The classes VI to IX will continue in hybrid mode till Friday, March 7, 2031."
    draft = extract_fixture(sentence)
    assert draft.facts[0].effectiveUntil == "till Friday, March 7, 2031"
    assert found(draft, fixture_document(sentence)) == set()


def test_printed_dates_that_contradict_each_other_are_refused():
    sentence = (
        "Classes for VI to IX will be conducted in hybrid mode from Monday, March 10, 2031"
        " till Friday, March 7, 2031."
    )
    draft = extract_fixture(sentence)
    expected = {("date_range_invalid", "T1-F01.effectiveDate")}
    assert found(draft, fixture_document(sentence)) == expected


def test_test_moved_to_the_same_date_is_refused():
    sentence = (
        "The Unit Tests for the Middle classes scheduled on Friday, March 7, 2031,"
        " will now be held on Friday, March 7, 2031."
    )
    draft = extract_fixture(sentence)
    assert found(draft, fixture_document(sentence)) == {("event_not_moved", "T1-F01.eventDate")}
