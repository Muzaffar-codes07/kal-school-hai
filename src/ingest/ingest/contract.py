"""Review record to the team's notice format, as in contracts/notices/*.json (owner: Role A).

Where the format needs something the circular does not print, such as the grades of a unit test,
this module refuses. A named reviewer has to add it with `correct`, so the addition is on record.
"""

from __future__ import annotations

from datetime import date
from typing import Any

from ingest.models import GRADE_ORDER, Fact, NoticeDraft
from ingest.parser import body_blocks, read_end_date
from ingest.pdf_extractor import SourceDocument, TextBlock

SCHOOL_ID = "sanskriti"
SERIES = "winter"

# The team's demo policy, NOT dates from the circulars: contracts/README.md says they "mark the
# fixture window" and do not mean that a school policy expired. The format requires both dates, so
# these fill in what a fact leaves open. A fact's own start or end always comes first. This is the
# only place to change them.
REPLAY_WINDOW = {
    "S18": (date(2026, 1, 19), date(2026, 1, 22)),
    "S20": (date(2026, 1, 21), date(2026, 1, 22)),
}

# The stable clause IDs agreed for the replay. Anything else is named after its topic.
CLAUSE_NAMES = {("S20", "lessons", "HYBRID"): "junior", ("S20", "lessons", "IN_PERSON"): "senior"}

# fact topic -> (contract topic, {fact value: contract value})
TOPICS: dict[str, tuple[str, dict[str, str]]] = {
    "class_mode": ("lessons", {"HYBRID": "HYBRID", "OFFLINE": "IN_PERSON"}),
    "unit_test_date": (
        "exam",
        {"RESCHEDULED": "MOVED", "AFTER_OFFLINE_CLASSES_RESUME": "DATE_PENDING"},
    ),
    "bus_schedule": ("transport", {"REGULAR_TIMINGS": "REGULAR"}),
    "send_to_school": ("request", {"REQUESTED_TO_SEND_WARDS": "PREFER_CAMPUS"}),
}


class ContractError(Exception):
    """The record cannot be expressed in the team format yet."""


def carried_facts(draft: NoticeDraft) -> list[Fact]:
    """Facts the team format has a topic for. The rest stay in the review record only."""
    return [fact for fact in draft.facts if fact.topic in TOPICS]


def reviewed_clauses(draft: NoticeDraft) -> list[str]:
    """The clause IDs a person vouched for: only facts marked reviewed, never simply all."""
    return [
        _clause_id(draft.noticeId, fact)
        for fact in carried_facts(draft)
        if fact.reviewStatus == "reviewed"
    ]


def to_contract(draft: NoticeDraft, document: SourceDocument) -> dict[str, Any]:
    problems: list[str] = []
    if draft.noticeId not in REPLAY_WINDOW:
        problems.append(f"no covered dates are agreed for {draft.noticeId}")
    if draft.issueDate is None:
        problems.append("the issue date is missing")
    clauses = []
    for fact in carried_facts(draft):
        missing = [f"{fact.factId}: {item}" for item in _missing(fact)]
        if draft.noticeId in REPLAY_WINDOW:
            missing += [f"{fact.factId}.{item}" for item in _date_problems(draft.noticeId, fact)]
        problems += missing
        if not missing and not problems:
            clauses.append(_clause(draft, fact, document))
    ids = [clause["id"] for clause in clauses]
    if len(ids) != len(set(ids)):
        problems.append("two facts map to the same clause ID")
    if problems:
        raise ContractError("not ready for the API:\n" + "\n".join(f"- {p}" for p in problems))
    return {
        "document": draft.noticeId,
        "schoolId": SCHOOL_ID,
        "sourceUrl": draft.source.url,
        "issued": str(draft.issueDate),
        "clauses": clauses,
    }


def _missing(fact: Fact) -> list[str]:
    topic, values = TOPICS[fact.topic]
    missing = []
    if fact.value not in values:
        missing.append(f"the contract has no value for '{fact.value}'")
    if not _grade_numbers(fact):
        missing.append(f"a reviewer must set grade (printed: {fact.gradeText or 'nothing'})")
    if topic == "exam" and not fact.previousDates:
        missing.append("a reviewer must set previousDates (the notice prints none)")
    if topic == "exam" and values.get(fact.value) == "MOVED" and fact.eventDate is None:
        missing.append("the new test date is missing")
    return missing


def _covered_dates(notice_id: str, fact: Fact) -> tuple[date, date]:
    """First and last day the clause applies."""
    start, end = REPLAY_WINDOW[notice_id]
    return fact.effectiveDate or start, read_end_date(fact.effectiveUntil) or end


def _borrowed_dates(notice_id: str, fact: Fact) -> list[str]:
    start, end = REPLAY_WINDOW[notice_id]
    borrowed = [] if fact.effectiveDate else [f"from {start}"]
    return borrowed if read_end_date(fact.effectiveUntil) else [*borrowed, f"through {end}"]


def replay_dates(draft: NoticeDraft) -> list[str]:
    """The exported dates that the team chose, so that nobody takes them for the school's."""
    borrowed = {fact.factId: _borrowed_dates(draft.noticeId, fact) for fact in carried_facts(draft)}
    return [f"{fact_id} {' and '.join(dates)}" for fact_id, dates in borrowed.items() if dates]


def _date_problems(notice_id: str, fact: Fact) -> list[str]:
    """Dates that would make the clause useless or contradictory for a parent."""
    try:
        first, last = _covered_dates(notice_id, fact)
    except ValueError as error:
        return [f"effectiveUntil: {error}"]
    problems = []
    if first > last:
        name = "effectiveDate" if fact.effectiveDate else "effectiveUntil"
        borrowed = " and ".join(_borrowed_dates(notice_id, fact))
        source = f"; {borrowed} is our replay window, not the notice" if borrowed else ""
        problems.append(
            f"{name}: the clause would run from {first} through {last}, so it would never apply"
            f"{source}"
        )
    if fact.eventDate and TOPICS[fact.topic][1].get(fact.value) == "DATE_PENDING":
        problems.append(f"eventDate: {fact.eventDate} is set, but the value says no date is known")
    return problems


def _grade_numbers(fact: Fact) -> list[int]:
    """Classes I to XII as 1 to 12. The contract has no number for Nursery."""
    return [GRADE_ORDER.index(grade) for grade in fact.grade if grade != "NURSERY"]


def _clause_id(notice_id: str, fact: Fact) -> str:
    topic, values = TOPICS[fact.topic]
    return f"{notice_id}-{CLAUSE_NAMES.get((notice_id, topic, values[fact.value]), topic)}"


def _clause(draft: NoticeDraft, fact: Fact, document: SourceDocument) -> dict[str, Any]:
    topic, values = TOPICS[fact.topic]
    value = values[fact.value]
    first, last = _covered_dates(draft.noticeId, fact)
    clause: dict[str, Any] = {
        "id": _clause_id(draft.noticeId, fact),
        "schoolId": SCHOOL_ID,
        "issuer": SCHOOL_ID,
        "series": SERIES,
        "issued": str(draft.issueDate),
        "from": str(first),
        "through": str(last),
        "topic": topic,
        "value": value,
        "grades": _grade_numbers(fact),
        "page": fact.page,
        "anchor": anchor_label(document, fact.anchor),
    }
    if topic == "exam":
        clause["examKind"] = "UNIT"
        clause["originalDates"] = [str(day) for day in fact.previousDates]
        if fact.eventDate:
            clause["newDate"] = str(fact.eventDate)
    return clause


def anchor_label(document: SourceDocument, anchor: str) -> str:
    """A location a parent can find on the page, in the words the contract samples use."""
    body: list[TextBlock] = body_blocks(document)
    index = next((i for i, block in enumerate(body) if block.anchor == anchor), None)
    if index is None:
        raise ContractError(f"{anchor} is not in the body of the notice")
    block = body[index]
    if block.marker and block.marker[0].isdigit():
        return f"Point {block.marker.rstrip('.')}"
    if index == 0:
        return "Opening paragraph"
    if index + 1 < len(body) and body[index + 1].text.startswith("Important Instructions"):
        return "Paragraph above Important Instructions"
    if "Unit Test" in block.text:
        return "Unit test paragraph"
    return f"Paragraph {index + 1}"
