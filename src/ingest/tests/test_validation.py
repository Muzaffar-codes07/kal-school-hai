import copy
import json

import pytest
from conftest import ROOT, fact
from jsonschema import Draft202012Validator, FormatChecker

from ingest.validator import (
    DraftInvalidError,
    check_against_source,
    errors,
    json_schema,
    parse_draft,
    publish_blockers,
)


@pytest.fixture
def raw(drafts):
    return drafts["S20"].model_dump(mode="json")


def raw_fact(raw, value):
    return next(item for item in raw["facts"] if item["value"] == value)


def codes(raw):
    with pytest.raises(DraftInvalidError) as caught:
        parse_draft(raw)
    return {issue.code for issue in caught.value.issues}


def source_codes(store, raw):
    draft = parse_draft(raw)
    return {issue.code for issue in errors(check_against_source(draft, store.document(draft)))}


def test_schema_file_is_current_and_accepts_the_data():
    schema = json.loads((ROOT / "src" / "ingest" / "notice.schema.json").read_text())
    assert schema == json_schema(), "run: notice-review schema src/ingest/notice.schema.json"
    Draft202012Validator.check_schema(schema)
    validator = Draft202012Validator(schema, format_checker=FormatChecker())
    for notice_id in ("S18", "S20"):
        data = json.loads((ROOT / "examples" / f"{notice_id}.json").read_text())
        assert list(validator.iter_errors(data)) == []
        data["facts"][0]["surprise"] = 1
        assert list(validator.iter_errors(data))


@pytest.mark.parametrize("value", ["2026-02-30", "21/01/2026", "tomorrow", 1768867200, True])
def test_invalid_dates_are_rejected(raw, value):
    raw["facts"][0]["effectiveDate"] = value
    with pytest.raises(DraftInvalidError, match="effectiveDate"):
        parse_draft(raw)


@pytest.mark.parametrize("name", ["evidence", "page", "anchor", "effectiveDate", "grade"])
def test_missing_fields_are_rejected(raw, name):
    del raw["facts"][0][name]
    assert codes(raw) == {"missing"}


def test_blank_evidence_is_rejected(raw):
    raw["facts"][0]["evidence"] = "  "
    assert codes(raw) == {"string_pattern_mismatch"}


def test_unsupported_fields_are_named(raw):
    raw["facts"][0]["colour"] = "red"
    with pytest.raises(DraftInvalidError, match="S20-F01.colour.*unsupported_field"):
        parse_draft(raw)


@pytest.mark.parametrize("flag", ["approved", "isApproved", "approved_by", "publicationStatus"])
def test_approval_flags_are_rejected_at_any_depth(raw, flag):
    nested = copy.deepcopy(raw)
    raw[flag] = True
    nested["facts"][0][flag] = True
    assert codes(raw) == codes(nested) == {"approval_flag_rejected"}


def test_approved_is_not_a_review_status(raw):
    raw["facts"][0]["reviewStatus"] = "approved"
    assert "literal_error" in codes(raw)


def test_reviewed_needs_a_review_record(raw):
    raw["facts"][0]["reviewStatus"] = "reviewed"
    assert codes(raw) == {"value_error"}


def test_junior_request_cannot_be_mandatory(raw):
    raw_fact(raw, "REQUESTED_TO_SEND_WARDS")["obligation"] = "mandatory"
    assert codes(raw) == {"value_error"}


def test_request_cannot_become_mandatory_in_any_category(store, raw):
    raw_fact(raw, "CANTEEN_VISITS_DISCOURAGED")["obligation"] = "mandatory"
    assert "request_made_mandatory" in source_codes(store, raw)
    raw_fact(raw, "REQUESTED_TO_SEND_WARDS").update(category="lessons", obligation="mandatory")
    assert codes(raw) == {"value_error"}


def test_transport_and_test_fields_cannot_mix(raw):
    other = copy.deepcopy(raw)
    raw_fact(raw, "REGULAR_TIMINGS")["eventDate"] = "2026-01-22"
    raw_fact(other, "RESCHEDULED")["pickupTime"] = "07:00"
    assert codes(raw) == codes(other) == {"value_error"}


def test_invented_pickup_time_is_caught(store, raw):
    raw_fact(raw, "REGULAR_TIMINGS").update(pickupTime="7:00 AM", notStated=["effectiveDate"])
    assert "pickup_time_invented" in source_codes(store, raw)


@pytest.mark.parametrize(
    ("change", "code"),
    [
        ({"evidence": "Classes are cancelled."}, "evidence_not_in_source"),
        ({"anchor": "p1-b04"}, "evidence_not_in_source"),
        ({"anchor": "p9-b01"}, "anchor_not_found"),
        ({"effectiveDate": "2026-01-23"}, "date_not_in_evidence"),
        ({"grade": ["VI", "VII", "VIII", "IX", "X", "XI"]}, "grade_not_in_evidence"),
        ({"obligation": "mandatory"}, "obligation_mismatch"),
    ],
)
def test_facts_that_differ_from_the_pdf_are_caught(store, raw, change, code):
    raw_fact(raw, "OFFLINE").update(change)
    assert code in source_codes(store, raw)


def test_changed_header_and_missing_issue_date_are_caught(store, raw):
    other = copy.deepcopy(raw)
    raw["issueDate"] = "2026-01-19"
    assert "date_not_in_evidence" in source_codes(store, raw)
    other["issueDate"] = None
    assert source_codes(store, other) == {"missing_issue_date"}


def test_draft_is_bound_to_its_exact_pdf(store, raw):
    raw["source"]["sha256"] = "0" * 64
    assert source_codes(store, raw) == {"source_changed"}


def test_unreviewed_draft_cannot_be_published(drafts):
    blockers = publish_blockers(drafts["S20"], {"S20-F01", "S20-F12"})
    assert [(b.code, b.path) for b in blockers] == [
        ("not_reviewed", "S20-F01"),
        ("not_reviewed", "S20-F12"),
    ]
    assert [b.code for b in publish_blockers(drafts["S20"], set())] == ["no_facts"]
    assert fact(drafts["S20"], "OFFLINE").reviewStatus == "draft"
