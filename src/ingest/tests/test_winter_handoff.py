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
EXPECTED = json.loads((WINTER / "expected.json").read_text(encoding="utf-8"))
GAPS = json.loads((WINTER / "known-gaps.json").read_text(encoding="utf-8"))


def squash(text: str) -> str:
    return re.sub(r"\s+", "", text).casefold()


@pytest.mark.parametrize("path", sorted(WINTER.glob("*.csv")), ids=lambda p: p.name)
def test_every_row_is_as_wide_as_the_header(path):
    with path.open(encoding="utf-8", newline="") as file:
        head, *body = csv.reader(file)
    assert not [row[0] for row in body if len(row) != len(head)]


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


def test_an_end_date_we_chose_says_why():
    for source in SOURCES.values():
        if source["reviewed_through"] or source["academic_through"]:
            assert source["limits_basis"], source["source_id"]
    for clause in CLAUSES:
        source = SOURCES[clause["source_id"]]
        if source["source_type"].startswith("authority"):
            # An order has a printed end or none. A limit of ours would look printed.
            assert not source["reviewed_through"], clause["source_id"]
        elif not clause["effective_through"] and clause["effective_from"]:
            assert source["reviewed_through"] >= clause["effective_from"]


def test_weekdays_are_explicit_numbers():
    for clause in CLAUSES:
        days = [int(day) for day in clause["weekdays"].split(",") if day]
        assert days == sorted(set(days)) and set(days) <= set(range(1, 8))
        if clause["source_id"] == "RJ1":
            assert days and 7 not in days


def test_the_bus_days_are_recorded_as_our_reading_and_no_time_is_claimed():
    bus = next(c for c in CLAUSES if c["topic"] == "bus_schedule")
    assert not re.search(r"monday|saturday|\d", bus["verified_quote"], re.IGNORECASE)
    assert "No class is printed" in bus["interpretation"]
    assert "No day is printed" in bus["interpretation"]
    assert "Whether a bus runs for XI, XII or Pre Primary on Saturday" in bus["unknown"]
    assert "pickup and drop-off time" in bus["unknown"]


def test_every_family_instruction_is_mapped_and_matches_what_the_replay_expects():
    # replay.test.mjs proves the expected lines against the API. This ties them to the map.
    mapping = {row["clause_id"]: row for row in rows("mapping")}
    family = [c for c in CLAUSES if c["audience"] != "staff"]
    assert list(mapping) == [c["clause_id"] for c in family]
    assert set(EXPECTED["clauses"]) == set(mapping)
    for clause in family:
        row = mapping[clause["clause_id"]]
        support = row["support_at_b7b37c2"]
        assert row["printed_instruction"] == clause["verified_quote"]
        assert (support != "NONE") == bool(EXPECTED["clauses"][clause["clause_id"]])
        assert bool(row["missing_field"]) == (support != "FULL"), clause["clause_id"]
        assert json.loads(row["proposed_representation"]) and row["risk"]
        agreed = "IN_MAIN" if support == "FULL" else "PROPOSED_NOT_AGREED"
        if clause["clause_id"] in {"LDK1-02", "RJ1-07"}:
            agreed = "IN_MAIN"
        assert row["contract_state"] == agreed


def test_results_cover_every_scenario_with_no_wrong_confident_answer():
    # Saved output only. The proof is the fresh run in replay.test.mjs.
    assert list(RESULTS) == [s["case_id"] for s in SCENARIOS]
    assert set(EXPECTED["cases"]) == set(RESULTS)
    gaps = {case for case, row in RESULTS.items() if row["known_gap"]}
    assert gaps == set(GAPS["cases"])
    for row in RESULTS.values():
        assert row["verdict"] != "WRONG_CONFIDENT" and row["exact_match"] == "PASS"


def test_every_parent_wording_has_both_languages():
    for row in rows("wording"):
        assert row["say_en"] and re.search(r"[\u0900-\u097f]", row["say_hi"]), row["wording_id"]
        assert bool(row["never_say_en"]) == bool(row["never_say_hi"]), row["wording_id"]


def test_one_office_has_one_id_and_one_web_address():
    # The API ties an issuer to a single address. A second one would be dropped without a word.
    offices: dict[str, set[str]] = {}
    for source in SOURCES.values():
        assert bool(source["issuer_id"]) == source["source_type"].startswith("authority")
        if source["issuer_id"]:
            host = source["official_url"].split("/")[2]
            offices.setdefault(source["issuer_id"], set()).add(host)
    assert SOURCES["D1056"]["issuer_id"] == SOURCES["D56"]["issuer_id"]
    assert all(len(hosts) == 1 for hosts in offices.values()), offices


def test_a_replacement_stays_unlinked_until_a_person_confirms_it():
    clauses = {c["clause_id"]: c for c in CLAUSES}
    for row in rows("replacements"):
        old, new = SOURCES[row["old_source"]], SOURCES[row["new_source"]]
        assert old["issuer_id"] == new["issuer_id"] == row["issuer_id"]
        assert old["printed_issue_date"] < new["printed_issue_date"]
        for clause_id in f"{row['old_says']},{row['new_says']}".split(","):
            assert clauses[clause_id]["grade_or_group"] == row["classes"]
        assert row["for"] and row["against"]
        assert (row["state"], row["second_reviewer"]) == ("NOT_LINKED", "PENDING")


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
