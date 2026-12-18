"""Expected values were transcribed by hand from the rendered PDF pages, not from the parser."""

from copy import deepcopy
from datetime import date

import pytest
from conftest import (
    PDFS,
    ROOT,
    URLS,
    extract_fixture,
    fact,
    needs_pdfs,
    review_carried,
    settle_scope,
)
from mock_api import running_mock
from pypdf import PdfWriter

from ingest.api_client import NoticeApi
from ingest.parser import RuleBasedExtractor, find_dates, find_grades
from ingest.pdf_extractor import UnreadablePdfError, extract_document
from ingest.review import publish, submit
from ingest.store import DraftProtectedError, Store, ingest_notice
from ingest.validator import DraftInvalidError

TO_V = ["NURSERY", "I", "II", "III", "IV", "V"]

# (value, category, obligation, anchor) for every fact, in reading order
EXPECTED = {
    "S18": [
        ("HYBRID", "lessons", "informational", "p1-b03"),
        ("SOME_TO_BE_RESCHEDULED", "activities", "informational", "p1-b04"),
        ("REVISED_SCHEDULE_TO_FOLLOW", "activities", "informational", "p1-b04"),
        ("AFTER_OFFLINE_CLASSES_RESUME", "unit_test", "informational", "p1-b05"),
        ("ONE_WEEK_GAP_NOT_ASSURED", "unit_test", "informational", "p1-b05"),
        ("PREPARE_WELL", "unit_test", "optional", "p1-b05"),
        ("CHECK_WEBSITE_AND_GOOGLE_CLASSROOM", "communication", "optional", "p1-b06"),
        ("KEEP_CAMERA_ON", "lessons", "optional", "p1-b07"),
        ("JOIN_CLASSES_PER_TIMETABLE", "lessons", "optional", "p1-b07"),
        ("WEAR_N95_MASK", "health_safety", "optional", "p1-b07"),
    ],
    "S20": [
        ("OFFLINE", "lessons", "informational", "p1-b03"),
        ("HYBRID", "lessons", "informational", "p1-b03"),
        ("OPERATIONAL_IN_ALL_CLASSROOMS", "health_safety", "informational", "p1-b04"),
        ("SCHOOL_STATES_IT_IS_EQUIPPED", "health_safety", "informational", "p1-b04"),
        ("REQUESTED_TO_SEND_WARDS", "junior_request", "optional", "p1-b04"),
        ("REGULAR_TIMINGS", "transport", "informational", "p1-b04"),
        ("WEAR_N95_MASK", "health_safety", "mandatory", "p1-b07"),
        ("WEAR_RFID", "health_safety", "mandatory", "p1-b07"),
        ("WEAR_WINTER_UNIFORM", "uniform_essentials", "mandatory", "p1-b09"),
        ("BRING_PACKED_TIFFIN", "uniform_essentials", "mandatory", "p1-b10"),
        ("CANTEEN_VISITS_DISCOURAGED", "uniform_essentials", "optional", "p1-b10"),
        ("RESCHEDULED", "unit_test", "informational", "p1-b11"),
        ("AVAILABLE_IN_CT_GC_SHORTLY", "unit_test", "informational", "p1-b12"),
        ("CHECK_WEBSITE_AND_GOOGLE_CLASSROOM", "communication", "optional", "p1-b12"),
    ],
}


@pytest.mark.parametrize("notice_id", ["S18", "S20"])
def test_every_fact_in_the_notice_is_extracted(drafts, notice_id):
    draft = drafts[notice_id]
    found = [(f.value, f.category, f.obligation, f.anchor) for f in draft.facts]
    assert found == EXPECTED[notice_id]
    assert draft.unclassifiedText == []


@pytest.mark.parametrize(
    ("notice_id", "issued", "number", "cited_date"),
    [
        ("S18", date(2026, 1, 18), "DE.23(28)/Sch.Br/2026/49", None),
        ("S20", date(2026, 1, 20), "D.E.23(28)/Sch.Br./2026/56", date(2026, 1, 20)),
    ],
)
def test_header(drafts, notice_id, issued, number, cited_date):
    draft = drafts[notice_id]
    assert (draft.issuer, draft.issueDate) == ("Sanskriti School", issued)
    assert draft.printedNoticeId is None
    assert [(r.number, r.date) for r in draft.references] == [(number, cited_date)]


def test_s18_class_mode(drafts):
    hybrid = fact(drafts["S18"], "HYBRID")
    assert hybrid.grade == [*TO_V, "VI", "VII", "VIII", "IX", "XI"]
    assert (hybrid.effectiveDate, hybrid.effectiveUntil) == (
        date(2026, 1, 19),
        "until further notice",
    )


def test_s18_gives_no_unit_test_date(drafts):
    test = fact(drafts["S18"], "AFTER_OFFLINE_CLASSES_RESUME")
    assert test.eventDate is None
    assert test.notStated == ["grade", "eventDate"]


def test_s20_class_viii_returns_and_class_iv_stays_hybrid(drafts):
    offline, hybrid = fact(drafts["S20"], "OFFLINE"), fact(drafts["S20"], "HYBRID")
    assert offline.grade == ["VI", "VII", "VIII", "IX", "XI"]
    assert offline.effectiveDate == date(2026, 1, 21)  # not the cited DOE circular's 20 January
    assert hybrid.grade == TO_V
    assert hybrid.effectiveDate is None and hybrid.notStated == ["effectiveDate"]


def test_s20_unit_test_moves_but_its_grades_are_left_to_a_human(drafts):
    test = fact(drafts["S20"], "RESCHEDULED")
    assert test.eventDate == date(2026, 1, 22)
    assert test.previousDates == [date(2026, 1, 19), date(2026, 1, 21)]
    assert test.effectiveDate is None
    assert (test.grade, test.gradeText) == ([], "Middle and Senior classes")
    assert test.reviewStatus == "needs_review"


def test_s20_junior_request_is_optional_and_its_grades_are_unresolved(drafts):
    request = fact(drafts["S20"], "REQUESTED_TO_SEND_WARDS")
    assert request.obligation == "optional"
    assert (request.grade, request.gradeText) == ([], "junior classes")
    assert request.openQuestions


def test_s20_transport_has_no_pickup_time_and_no_test_date(drafts):
    buses = [f for f in drafts["S20"].facts if f.category == "transport"]
    assert [f.evidence for f in buses] == ["Buses will ply at regular timings."]
    assert buses[0].pickupTime is None and "pickupTime" in buses[0].notStated
    assert buses[0].eventDate is None


@needs_pdfs
@pytest.mark.parametrize("notice_id", ["S18", "S20"])
def test_committed_data_still_matches_its_pdf(notice_id):
    from ingest.validator import check_against_source, errors

    store = Store(ROOT / "examples")
    draft = store.load(notice_id)
    assert draft.source.file == PDFS[notice_id]
    assert errors(check_against_source(draft, store.document(draft))) == []


@pytest.mark.parametrize(
    ("text", "question"),
    [
        ("on 01/02/2031", "ambiguous"),
        ("on January 20", "no year"),
        ("on February 30, 2031", "does not exist"),
        ("on Monday, January 20, 2026", "is a Tuesday"),
        ("on January 19 and January 21, 2026", "no weekday to confirm"),
    ],
)
def test_uncertain_dates_become_questions(text, question):
    dates, questions = find_dates(text)
    assert len(dates) == (1 if "21, 2026" in text else 0)
    assert len(questions) == 1 and question in questions[0]


def test_date_formats():
    dates, questions = find_dates("from 3rd March 2031 to Friday, March 7, 2031")
    assert [d.value for d in dates] == [date(2031, 3, 3), date(2031, 3, 7)]
    assert questions == []


def test_grade_lists():
    assert find_grades("classes for X and XII")[0] == ["X", "XII"]
    assert find_grades("I will write to the class")[0] == []


def test_missing_issue_date_goes_to_review():
    draft = extract_fixture("Buses will ply at regular timings.", date="")
    assert draft.issueDate is None
    assert draft.openQuestions and draft.reviewStatus == "needs_review"


def test_tomorrow_that_contradicts_the_date_goes_to_review():
    draft = extract_fixture(
        "All classes from VI to IX will be held in offline mode from tomorrow, March 9, 2031."
    )
    assert "tomorrow" in draft.facts[0].openQuestions[0]


def test_negated_sentence_goes_to_review():
    draft = extract_fixture("All classes from VI to IX will not be held in offline mode.")
    assert draft.facts[0].reviewStatus == "needs_review"


def test_unknown_sentence_is_reported_not_dropped():
    draft = extract_fixture("The library will close at noon.")
    assert [t.evidence for t in draft.unclassifiedText] == ["The library will close at noon."]
    assert draft.reviewStatus == "needs_review"


def _blank_pdf(path):
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.write(path)


def test_unreadable_pdfs_are_rejected(tmp_path):
    _blank_pdf(tmp_path / "scan.pdf")
    (tmp_path / "broken.pdf").write_bytes(b"not a pdf")
    for name in ("scan.pdf", "broken.pdf", "missing.pdf"):
        with pytest.raises(UnreadablePdfError):
            extract_document(tmp_path / name, "https://example.com/x.pdf")


def test_failed_import_keeps_the_draft_and_queues_manual_review(store, drafts):
    before = store.draft_path("S20").read_bytes()
    _blank_pdf(store.data_dir / "circulars" / "scan.pdf")
    with pytest.raises(UnreadablePdfError):
        ingest_notice(store, RuleBasedExtractor(), "S20", "scan.pdf", URLS["S20"], replace=True)
    assert store.draft_path("S20").read_bytes() == before
    assert store.failures()["S20"]["file"] == "scan.pdf"

    ingest_notice(store, RuleBasedExtractor(), "S20", PDFS["S20"], URLS["S20"])
    assert store.failures() == {}


class _Misreading(RuleBasedExtractor):
    """TEST FIXTURE: stands in for an AI extractor that gets something wrong."""

    name = "misreading-fixture"

    def __init__(self, change):
        self.change = change

    def extract(self, document, notice_id):
        draft = super().extract(document, notice_id)
        self.change(draft)
        return draft


def _invent_evidence(draft):
    draft.facts[5].evidence = "Buses will leave at 7:05 AM."


def _approve_itself(draft):
    draft.reviewVersion = 2


@pytest.mark.parametrize("change", [_invent_evidence, _approve_itself])
def test_extractor_output_is_not_trusted(store, change):
    with pytest.raises(DraftInvalidError):
        ingest_notice(store, _Misreading(change), "S20", PDFS["S20"], URLS["S20"])
    assert not store.draft_path("S20").exists()


def _wrong_test_date(draft):
    next(item for item in draft.facts if item.value == "RESCHEDULED").eventDate = date(2026, 1, 23)


def _plausible_but_different(draft):
    draft.openQuestions.append("A question nobody asked before")


@pytest.mark.parametrize(
    ("change", "refusal"),
    [
        (None, UnreadablePdfError),
        (_invent_evidence, DraftInvalidError),
        (_approve_itself, DraftInvalidError),
        (_wrong_test_date, DraftInvalidError),
        (_plausible_but_different, DraftProtectedError),
    ],
)
def test_a_failed_or_wrong_reading_changes_nothing_that_is_published(
    store, drafts, change, refusal
):
    """Issue #20, for any extractor: reading a notice again can't touch the approved plan."""
    settle_scope(store, "S20")
    review_carried(store, "S20")
    with running_mock() as (server, url):
        submit(store, NoticeApi(url), "S20")
        publish(store, NoticeApi(url), "S20")
        record = store.draft_path("S20").read_bytes()
        approved = deepcopy((server.revision, server.published, server.drafts, server.reviews))
        calls = len(server.calls)

        _blank_pdf(store.data_dir / "circulars" / "scan.pdf")
        file = PDFS["S20"] if change else "scan.pdf"
        with pytest.raises(refusal):
            ingest_notice(
                store, _Misreading(change or (lambda _: None)), "S20", file, URLS["S20"], True
            )

        assert store.draft_path("S20").read_bytes() == record
        assert approved == (server.revision, server.published, server.drafts, server.reviews)
        assert len(server.calls) == calls, "reading a notice never contacts the API"
    if refusal is not DraftProtectedError:
        assert store.failures()["S20"]["file"] == file, "a person has to see it"


def test_edited_draft_is_replaced_only_on_request(store, drafts):
    path = store.draft_path("S20")
    path.write_text(path.read_text().replace("'CT_GC' is not explained", "EDITED"))
    with pytest.raises(DraftProtectedError, match="--replace"):
        ingest_notice(store, RuleBasedExtractor(), "S20", PDFS["S20"], URLS["S20"])
    assert "EDITED" in path.read_text()
    ingest_notice(store, RuleBasedExtractor(), "S20", PDFS["S20"], URLS["S20"], replace=True)
    assert "EDITED" not in path.read_text()


def test_file_must_be_inside_the_circulars_folder(store):
    with pytest.raises(ValueError, match="file name only"):
        ingest_notice(store, RuleBasedExtractor(), "S20", "../S20.pdf", URLS["S20"])
