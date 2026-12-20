"""The reviewed winter notices in review/winter: consistent, traceable and kept out of the code."""

import csv
import hashlib
import json
import os
import re
from datetime import date, datetime, timedelta
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
WINTER = ROOT / "review" / "winter"
ORIGINALS = os.environ.get("KSH_WINTER_ORIGINALS")
SCANNED = {"D56"}  # page 1 has no text layer; read from the page image


def rows(name: str) -> list[dict[str, str]]:
    with (WINTER / f"{name}.csv").open(encoding="utf-8", newline="") as file:
        return list(csv.DictReader(file))


SOURCES = {row["source_id"]: row for row in rows("sources")}
CLAUSES = rows("clauses")
SCENARIOS = rows("scenarios")
RESULTS = {row["case_id"]: row for row in rows("results")}


def squash(text: str) -> str:
    return re.sub(r"\s+", "", text).casefold()


def test_ids_are_unique():
    wording = rows("wording")
    for table, key in (
        (CLAUSES, "clause_id"),
        (SCENARIOS, "case_id"),
        (wording, "wording_id"),
    ):
        ids = [row[key] for row in table]
        assert len(ids) == len(set(ids))


@pytest.mark.parametrize("source", SOURCES.values(), ids=SOURCES)
def test_a_source_says_where_and_when_it_was_fetched(source):
    assert re.fullmatch(r"[a-f0-9]{64}", source["sha256"])
    assert source["official_url"].startswith("https://")
    datetime.strptime(source["retrieved_at_utc"], "%Y-%m-%dT%H:%M:%SZ")
    assert source["time_zone"] == "Asia/Kolkata"
    # An undated document stays undated. The gap is never filled from a file path.
    assert source["printed_issue_date"] or source["source_id"] == "HP3"


@pytest.mark.parametrize("clause", CLAUSES, ids=lambda c: c["clause_id"])
def test_a_clause_is_traceable_and_invents_no_date(clause):
    assert clause["source_id"] in SOURCES
    assert clause["verified_quote"] and clause["printed_anchor"] and clause["page"]
    start, end = clause["effective_from"], clause["effective_through"]
    if start and end:
        assert date.fromisoformat(start) <= date.fromisoformat(end)
    if not start:
        assert clause["unknown"], "a missing start must be named as unknown"
    assert clause["second_reviewer"] == "PENDING"


def test_open_ended_instructions_have_no_end_date():
    for source in ("RJ1", "S14", "D1056", "D56"):
        assert {c["effective_through"] for c in CLAUSES if c["source_id"] == source} == {""}


def test_both_bus_directions_are_separate_and_need_a_usual_time():
    offsets = {c["direction"]: c for c in CLAUSES if c["topic"] == "bus_offset"}
    assert {way: c["value"] for way, c in offsets.items()} == {"to_school": "70", "home": "40"}
    assert all("Usual" in c["unknown"] for c in offsets.values())

    # Fictional usual times, for the arithmetic only.
    def shifted(usual: str, minutes: str) -> str:
        moved = datetime.strptime(usual, "%H:%M") + timedelta(minutes=int(minutes))
        return moved.strftime("%H:%M")

    assert shifted("07:00", offsets["to_school"]["value"]) == "08:10"
    assert shifted("15:10", offsets["home"]["value"]) == "15:50"


def test_a_request_is_not_recorded_as_a_rule():
    force = {c["clause_id"]: c["force"] for c in CLAUSES}
    arrival = next(c for c in CLAUSES if c["topic"] == "requested_arrival")
    gate = next(c for c in CLAUSES if c["topic"] == "gate_close")
    assert force[arrival["clause_id"]] == "REQUEST"
    assert (arrival["value"], gate["value"]) == ("08:25", "08:30")
    assert "request" in arrival["verified_quote"]


def test_every_family_instruction_is_mapped_and_gaps_match_the_replay():
    mapping = {row["clause_id"]: row for row in rows("mapping")}
    family = [c for c in CLAUSES if c["audience"] != "staff"]
    assert list(mapping) == [c["clause_id"] for c in family]
    # The topics replay.mjs can send are exactly the ones the map says fit, fully or in part.
    script = (WINTER / "replay.mjs").read_text(encoding="utf-8")
    sendable = set(re.findall(r"^  (\w+): (?:c|\(\)) =>", script, re.MULTILINE))
    for clause in family:
        row = mapping[clause["clause_id"]]
        assert row["printed_instruction"] == clause["verified_quote"]
        assert (row["api_support"] != "NONE") == (clause["topic"] in sendable), clause["clause_id"]
        assert bool(row["missing_field"]) == (row["api_support"] != "FULL"), clause["clause_id"]
        assert json.loads(row["proposed_representation"]) and row["risk"]
        assert row["contract_state"] == "PROPOSED_NOT_AGREED"


def test_results_cover_every_scenario_with_no_wrong_confident_answer():
    assert set(RESULTS) == {s["case_id"] for s in SCENARIOS}
    for scenario in SCENARIOS:
        result = RESULTS[scenario["case_id"]]
        assert result["expected_action"] == scenario["expected_action"], "results are out of date"
        assert result["verdict"] != "WRONG_CONFIDENT"


def test_printed_facts_that_go_missing_are_listed_not_hidden():
    # Open gaps in #100. When the API carries one, rerun replay.mjs and shorten this list.
    missing = {case: row["missing_facts"] for case, row in RESULTS.items() if row["missing_facts"]}
    assert missing == {
        "SHI-1a": "HOSTEL_RETURN=yes",
        "JAI-1": "uniform=yes",
        "JAI-2": "uniform=yes",
        "JAI-3": "uniform=yes",
    }


def test_every_parent_wording_has_both_languages():
    for row in rows("wording"):
        assert row["say_en"] and re.search(r"[\u0900-\u097f]", row["say_hi"]), row["wording_id"]
        assert bool(row["never_say_en"]) == bool(row["never_say_hi"]), row["wording_id"]


def test_no_new_school_is_written_into_the_code():
    names = {c["campus_id"] for c in CLAUSES} - {"", "sanskriti"}
    assert names
    for path in [*(ROOT / "src").rglob("*.mjs"), *(ROOT / "src/ingest/ingest").rglob("*.py")]:
        text = path.read_text(encoding="utf-8")
        assert not [name for name in names if name in text], path


@pytest.mark.skipif(not ORIGINALS, reason="set KSH_WINTER_ORIGINALS to the originals folder")
@pytest.mark.parametrize("source_id", SOURCES)
def test_quotes_are_in_the_originals(source_id):
    from pypdf import PdfReader

    path = Path(str(ORIGINALS)) / f"{source_id}.pdf"
    assert hashlib.sha256(path.read_bytes()).hexdigest() == SOURCES[source_id]["sha256"]
    if source_id in SCANNED:
        pytest.skip("scanned page: the quote was read from the image")
    text = squash("".join(page.extract_text() for page in PdfReader(path).pages))
    for clause in CLAUSES:
        if clause["source_id"] == source_id:
            assert squash(clause["verified_quote"]) in text, clause["clause_id"]
