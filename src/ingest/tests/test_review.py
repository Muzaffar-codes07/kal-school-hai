import json
import shutil
import socket

import pytest
from conftest import NOTE, PDFS, REVIEWER, ROOT, URLS, fact, review_carried, settle_scope
from mock_api import running_mock

from ingest.api_client import (
    ApiContractError,
    ApiError,
    ApiUnavailableError,
    NoticeApi,
    publish_key,
    sign,
)
from ingest.contract import ContractError, carried_facts, reviewed_clauses
from ingest.parser import RuleBasedExtractor
from ingest.pdf_extractor import UnreadablePdfError
from ingest.review import (
    ReviewError,
    export,
    main,
    parse_assignments,
    publish,
    require_reviewer,
    review_fact,
    submit,
)
from ingest.store import DraftProtectedError, ingest_notice
from ingest.validator import DraftInvalidError, check_against_source

S20_CLAUSES = ["S20-senior", "S20-junior", "S20-request", "S20-transport", "S20-exam"]


@pytest.fixture
def mock_api():
    with running_mock() as (server, url):
        yield server, NoticeApi(url)


@pytest.fixture
def submitted(store, drafts, mock_api):
    """S20, fully reviewed and submitted: draft version 1 on a school at revision 0."""
    settle_scope(store, "S20")
    review_carried(store, "S20")
    submit(store, mock_api[1], "S20")
    return mock_api


def refusal(call):
    with pytest.raises(ApiError) as caught:
        call()
    return caught.value.status, caught.value.code


# --- review decisions ---


def test_correction_is_recorded_and_versioned(store, drafts):
    target = fact(drafts["S20"], "RESCHEDULED")
    changes = parse_assignments(["grade=VI,VII,VIII"])
    draft, issues = review_fact(store, "S20", target.factId, REVIEWER, "corrected", NOTE, changes)
    corrected = fact(draft, "RESCHEDULED")
    assert corrected.grade == ["VI", "VII", "VIII"]
    assert corrected.notStated == [] and corrected.reviewStatus == "reviewed"
    assert corrected.review.previousValues == {"grade": []}
    assert corrected.evidence == target.evidence
    assert draft.reviewVersion == 2 and store.load("S20") == draft
    # Not printed in the notice, so it stays visible as the reviewer's addition.
    assert [(i.code, i.severity) for i in issues] == [("grade_not_in_evidence", "warning")]


def test_extracted_value_survives_repeated_corrections(store, drafts):
    target = fact(drafts["S20"], "RESCHEDULED").factId
    for grades in ("grade=VI", "grade=VI,VII"):
        draft, _ = review_fact(
            store, "S20", target, REVIEWER, "corrected", NOTE, parse_assignments([grades])
        )
    assert fact(draft, "RESCHEDULED").review.previousValues == {"grade": []}


def test_open_question_needs_an_explanation(store, drafts):
    target = fact(drafts["S20"], "REQUESTED_TO_SEND_WARDS")
    with pytest.raises(ReviewError, match="junior classes"):
        review_fact(store, "S20", target.factId, REVIEWER, "confirmed")


def test_flag_sends_a_reviewed_fact_back(store, drafts):
    target = fact(drafts["S20"], "REGULAR_TIMINGS").factId
    review_fact(store, "S20", target, REVIEWER, "confirmed")
    draft, _ = review_fact(store, "S20", target, REVIEWER, "flagged", NOTE)
    flagged = fact(draft, "REGULAR_TIMINGS")
    assert flagged.reviewStatus == draft.reviewStatus == "needs_review"
    assert NOTE in flagged.openQuestions[0]


@pytest.mark.parametrize(
    ("value", "change"),
    [
        ("REGULAR_TIMINGS", "pickupTime=7:00 AM"),
        ("REQUESTED_TO_SEND_WARDS", "obligation=mandatory"),
        ("CANTEEN_VISITS_DISCOURAGED", "obligation=mandatory"),
        ("OFFLINE", "effectiveDate=21/01/2026"),
    ],
)
def test_harmful_corrections_are_refused(store, drafts, value, change):
    before = store.draft_path("S20").read_bytes()
    with pytest.raises((DraftInvalidError, ValueError)):
        review_fact(
            store, "S20", fact(drafts["S20"], value).factId, REVIEWER, "corrected", NOTE,
            parse_assignments([change]),
        )  # fmt: skip
    assert store.draft_path("S20").read_bytes() == before


@pytest.mark.parametrize("change", ["evidence=x", "reviewStatus=reviewed", "approved=true"])
def test_protected_fields_cannot_be_set(change):
    with pytest.raises(ReviewError, match="cannot set"):
        parse_assignments([change])


def test_edit_after_review_is_detected(store, drafts):
    target = fact(drafts["S20"], "BRING_PACKED_TIFFIN").factId
    review_fact(store, "S20", target, REVIEWER, "confirmed")
    path = store.draft_path("S20")
    raw = json.loads(path.read_text())
    next(item for item in raw["facts"] if item["factId"] == target)["notStated"] = ["grade"]
    path.write_text(json.dumps(raw))
    draft = store.load("S20")
    found = check_against_source(draft, store.document(draft))
    assert [(i.code, i.path) for i in found] == [("edited_after_review", target)]


def test_review_work_is_never_replaced_by_a_new_import(store, drafts):
    review_fact(store, "S20", "S20-F01", REVIEWER, "confirmed")
    with pytest.raises(DraftProtectedError):
        ingest_notice(store, RuleBasedExtractor(), "S20", PDFS["S20"], URLS["S20"], replace=True)
    assert store.load("S20").reviewVersion == 2


def test_reviewers_must_be_listed():
    assert require_reviewer("asha", {"KSH_REVIEWERS": "ravi, asha"}) == "asha"
    for env in ({}, {"KSH_REVIEWERS": ""}, {"KSH_REVIEWERS": "ravi"}):
        with pytest.raises(ReviewError):
            require_reviewer("asha", env)
    with pytest.raises(ReviewError):
        require_reviewer("", {"KSH_REVIEWERS": ","})


# --- API integration, against the MOCK ---


def test_unresolved_scope_never_reaches_the_api(store, drafts, mock_api):
    server, api = mock_api
    with pytest.raises(ContractError, match="S20-F12: a reviewer must set grade"):
        submit(store, api, "S20")
    assert server.calls == []


def test_reviewed_notices_are_submitted_and_published(store, drafts, mock_api):
    server, api = mock_api
    for revision, notice_id in enumerate(("S18", "S20"), start=1):
        settle_scope(store, notice_id)
        review_carried(store, notice_id)
        created = submit(store, api, notice_id)
        assert (created["noticeId"], created["draftVersion"]) == (notice_id, 1)
        receipt = publish(store, api, notice_id)
        expected = {"schoolId": "sanskriti", "noticeId": notice_id, "revision": revision}
        assert receipt == {**expected, "mock": True}
        assert server.published[notice_id] == export(store, notice_id)[1]
    with pytest.raises(ReviewError, match="already published"):
        publish(store, api, "S20")


def test_unreviewed_draft_never_reaches_publish(store, drafts, mock_api):
    server, api = mock_api
    settle_scope(store, "S20")
    submit(store, api, "S20")
    with pytest.raises(DraftInvalidError, match="not_reviewed"):
        publish(store, api, "S20")
    assert len(server.calls) == 1 and server.published == {}


# --- the reviewed clauses that go with a publish request ---


def test_only_reviewed_facts_are_vouched_for(store, drafts):
    assert reviewed_clauses(store.load("S20")) == []
    settle_scope(store, "S20")  # three facts are corrected, the two lesson facts are still open
    assert reviewed_clauses(store.load("S20")) == ["S20-request", "S20-transport", "S20-exam"]
    review_fact(store, "S20", fact(drafts["S20"], "REGULAR_TIMINGS").factId, REVIEWER, "flagged",
                NOTE)  # fmt: skip
    assert reviewed_clauses(store.load("S20")) == ["S20-request", "S20-exam"]


def test_facts_that_are_not_sent_are_never_vouched_for(store, drafts):
    review_fact(store, "S20", fact(drafts["S20"], "WEAR_N95_MASK").factId, REVIEWER, "confirmed")
    assert reviewed_clauses(store.load("S20")) == []


def test_publishing_with_nothing_reviewed_sends_nothing(store, drafts, mock_api):
    """Even when the API already holds a matching draft."""
    server, api = mock_api
    settle_scope(store, "S20")
    submit(store, api, "S20")
    raw = json.loads(store.draft_path("S20").read_text())
    for item in raw["facts"]:
        item.update(review=None, reviewStatus="needs_review")
    store.draft_path("S20").write_text(json.dumps(raw))
    assert reviewed_clauses(store.load("S20")) == []
    with pytest.raises(DraftInvalidError):
        publish(store, api, "S20")
    assert server.publish_requests == [] and server.published == {}


def test_publish_sends_the_reviewed_clauses_for_the_draft_the_api_holds(store, submitted):
    server, api = submitted
    submit(store, api, "S20")  # the same content again, so the API now holds version 2
    publish(store, api, "S20")
    [(key, body)] = server.publish_requests
    assert body == {"draftVersion": 2, "expectedRevision": 0, "reviewedClauses": S20_CLAUSES}
    assert key == publish_key("S20", 2, 0)
    assert server.reviews[1]["draftVersion"] == 2
    assert server.reviews[1]["clauses"] == sorted(S20_CLAUSES)


@pytest.mark.parametrize(
    "clauses",
    [
        [],
        S20_CLAUSES[1:],
        [*S20_CLAUSES, "S18-exam"],
        [*S20_CLAUSES, S20_CLAUSES[0]],
        [S20_CLAUSES[1], *S20_CLAUSES[1:]],
    ],
    ids=["none", "one-missing", "one-extra", "duplicate", "duplicate-hides-a-missing-one"],
)
def test_a_list_that_does_not_match_the_draft_is_refused(submitted, clauses):
    server, api = submitted
    refused = refusal(lambda: api.request_publication("S20", 1, 0, clauses))
    assert refused == (422, "REVIEW_INCOMPLETE")
    assert server.published == {} and len(server.publish_requests) == 1
    assert api.request_publication("S20", 1, 0, S20_CLAUSES)["revision"] == 1


@pytest.mark.parametrize(
    "change",
    [
        {"reviewedClauses": None},
        {"reviewedClauses": "S20-exam"},
        {"reviewedClauses": ["bad id"]},
        {"reviewedClauses": ["x"] * 51},
        {"reviewer": "someone"},
        {"approved": True},
    ],
)
def test_the_mock_refuses_a_malformed_command(submitted, change):
    server, api = submitted
    good = {"draftVersion": 1, "expectedRevision": 0, "reviewedClauses": S20_CLAUSES}
    without_list = {name: good[name] for name in ("draftVersion", "expectedRevision")}
    for body in ({**good, **change}, without_list):
        send = lambda body=body: api._call(  # noqa: E731
            "POST", "/notices/S20/publish", body, {"Idempotency-Key": "k"}
        )
        assert refusal(send) == (422, "INVALID_COMMAND")
    assert server.published == {}


def test_a_review_of_an_older_draft_is_refused(store, submitted):
    server, api = submitted
    submit(store, api, "S20")
    refused = refusal(lambda: api.request_publication("S20", 1, 0, S20_CLAUSES))
    assert refused == (409, "STALE_DRAFT") and server.published == {}


def test_a_draft_replaced_while_publishing_is_refused(store, submitted, monkeypatch):
    """A newer draft arrives between reading the API's draft and publishing it."""
    server, api = submitted
    read = NoticeApi.get_notice

    def read_then_replace(self, notice_id):
        found = read(self, notice_id)
        server.create({**found["notice"], "issued": "2026-01-21"})
        return found

    monkeypatch.setattr(NoticeApi, "get_notice", read_then_replace)
    assert refusal(lambda: publish(store, api, "S20")) == (409, "STALE_DRAFT")
    assert server.published == {}


def test_a_changed_draft_needs_a_new_review(store, submitted):
    server, api = submitted
    target = fact(store.load("S20"), "RESCHEDULED").factId
    review_fact(store, "S20", target, REVIEWER, "flagged", NOTE)
    submit(store, api, "S20")
    with pytest.raises(DraftInvalidError, match=f"{target}.*needs_review"):
        publish(store, api, "S20")
    assert server.publish_requests == []
    review_fact(store, "S20", target, REVIEWER, "confirmed", NOTE)
    assert publish(store, api, "S20")["revision"] == 1


def test_a_retry_in_another_order_gets_the_same_receipt(submitted):
    server, api = submitted
    first = api.request_publication("S20", 1, 0, S20_CLAUSES)
    saved = dict(server.reviews[1])
    assert api.request_publication("S20", 1, 0, S20_CLAUSES[::-1]) == first
    assert server.reviews == {1: saved} and server.revision == 1


def test_a_changed_list_cannot_reuse_a_published_key(submitted):
    server, api = submitted
    api.request_publication("S20", 1, 0, S20_CLAUSES)
    saved = dict(server.reviews[1])
    refused = refusal(lambda: api.request_publication("S20", 1, 0, S20_CLAUSES[1:]))
    assert refused == (409, "KEY_REUSED")
    assert server.reviews == {1: saved} and server.revision == 1


def test_publish_refuses_when_the_api_holds_another_draft(store, drafts, mock_api):
    server, api = mock_api
    settle_scope(store, "S20")
    review_carried(store, "S20")
    submit(store, api, "S20")
    target = fact(store.load("S20"), "RESCHEDULED").factId
    changes = parse_assignments(["grade=VII,VIII"])
    review_fact(store, "S20", target, REVIEWER, "corrected", NOTE, changes)
    with pytest.raises(ReviewError, match="run submit"):
        publish(store, api, "S20")
    assert server.published == {}


def test_failed_import_preserves_the_published_plan(store, drafts, mock_api):
    server, api = mock_api
    settle_scope(store, "S20")
    review_carried(store, "S20")
    submit(store, api, "S20")
    publish(store, api, "S20")
    published, calls = json.dumps(server.published), len(server.calls)
    (store.data_dir / "circulars" / "broken.pdf").write_bytes(b"not a pdf")
    with pytest.raises(UnreadablePdfError):
        ingest_notice(store, RuleBasedExtractor(), "S20", "broken.pdf", URLS["S20"], replace=True)
    assert json.dumps(server.published) == published
    assert len(server.calls) == calls


def test_lost_publish_reply_is_retried_without_publishing_twice(submitted):
    server, api = submitted
    server.lose_next_reply = True
    receipt = api.request_publication("S20", 1, 0, S20_CLAUSES)
    assert receipt["revision"] == server.revision == 1
    assert [call[1].rsplit("/", 1)[1] for call in server.calls] == ["notices", "publish", "publish"]
    first, second = server.publish_requests
    assert first == second, "a retry must repeat the original request"


def test_storage_failure_is_retried_with_the_same_request(store, submitted):
    server, api = submitted
    found = api.get_notice("S20")
    server.fail_next = [(503, "STORE_UNAVAILABLE")] * 2
    clauses = reviewed_clauses(store.load("S20"))
    receipt = api.request_publication(
        "S20", found["draftVersion"], found["currentRevision"], clauses
    )
    assert receipt["revision"] == server.revision == 1


@pytest.mark.parametrize(
    ("status", "code", "attempts"),
    [(503, "STORE_UNAVAILABLE", 3), (500, "INTERNAL_ERROR", 1)],
)
def test_server_failures_are_reported_and_publish_nothing(submitted, status, code, attempts):
    server, api = submitted
    before = len(server.calls)
    server.fail_next = [(status, code)] * attempts
    assert refusal(lambda: api.request_publication("S20", 1, 0, S20_CLAUSES)) == (status, code)
    assert len(server.calls) - before == attempts and server.published == {}


def test_an_unlisted_sign_in_is_refused(store, submitted):
    server, api = submitted
    server.signed_in = False
    assert refusal(lambda: publish(store, api, "S20")) == (403, "REVIEWER_REQUIRED")
    assert server.published == {}


def test_errors_say_what_to_do_next():
    error = ApiError(409, '{"error": "STALE_REVISION", "currentRevision": 4}')
    assert (error.status, error.code) == (409, "STALE_REVISION")
    assert '"currentRevision": 4' in str(error) and "run status" in str(error)
    for detail in ("Bad Gateway", '{"message": "Forbidden"}', "[]", '{"error": 5}'):
        plain = ApiError(502, detail)
        assert plain.code is None and str(plain) == f"API returned 502: {detail}"


def test_publish_request_matches_the_contract_sample(monkeypatch):
    sent = []
    monkeypatch.setattr(NoticeApi, "_call", lambda _, *request: sent.append(request) or {})
    NoticeApi("http://localhost:1").request_publication("S20", 1, 1, S20_CLAUSES)
    method, path, body, headers = sent[0]
    assert (method, path) == ("POST", "/notices/S20/publish")
    sample = json.loads((ROOT / "contracts/requests/publish-s20.json").read_text())
    for command in (body, sample):  # contracts/v1.md: the order of the clauses does not matter
        command["reviewedClauses"] = sorted(command.get("reviewedClauses", []))
    assert body == sample
    assert headers == {"Idempotency-Key": publish_key("S20", 1, 1)}
    assert publish_key("S20", 1, 1) != publish_key("S20", 1, 2)


def test_the_committed_records_vouch_for_exactly_the_seven_clauses(store):
    """Our real review records: seven facts are reviewed, and no other clause may be named."""
    expected = {"S18": ["S18-lessons", "S18-exam"], "S20": S20_CLAUSES}
    for notice_id, clauses in expected.items():
        shutil.copy(ROOT / "examples" / f"{notice_id}.json", store.data_dir)
        draft = store.load(notice_id)
        assert reviewed_clauses(draft) == clauses
        assert {item.factId for item in draft.facts if item.reviewStatus == "reviewed"} == {
            item.factId for item in carried_facts(draft)
        }


def test_server_refusals_are_reported(store, drafts, mock_api):
    server, api = mock_api
    settle_scope(store, "S20")
    submit(store, api, "S20")
    for status, call in (
        (409, lambda: api.request_publication("S20", 1, 99, S20_CLAUSES)),
        (409, lambda: api.request_publication("S20", 99, 0, S20_CLAUSES)),
        (404, lambda: api.request_publication("S99", 1, 0, S20_CLAUSES)),
        (404, lambda: api.get_notice("S99")),
        (422, lambda: api.submit_draft({"document": "S20", "approved": True})),
    ):
        with pytest.raises(ApiError) as caught:
            call()
        assert caught.value.status == status
    assert server.published == {}


def test_unreachable_api_is_not_reported_as_success():
    with socket.socket() as unused:
        unused.bind(("127.0.0.1", 0))
        port = unused.getsockname()[1]
    # The socket is closed now, so the connection is refused at once instead of timing out.
    api = NoticeApi(f"http://127.0.0.1:{port}")
    for call in (lambda: api.get_notice("S20"), lambda: api.request_publication("S20", 1, 1, [])):
        with pytest.raises(ApiUnavailableError):
            call()


def test_unexpected_response_is_a_contract_error(monkeypatch):
    good = {"notice": {}, "draftVersion": 1, "currentRevision": 1}
    for change in ({"notice": None}, {"draftVersion": "1"}, {"currentRevision": True}):
        monkeypatch.setattr(NoticeApi, "_call", lambda *_, reply=change: {**good, **reply})
        with pytest.raises(ApiContractError):
            NoticeApi("http://localhost:1").get_notice("S20")


@pytest.mark.parametrize(
    "url",
    [
        "http://example.com",
        "https://example.com",
        "http://abc1.execute-api.ap-south-1.amazonaws.com",
        "https://abc1.execute-api.ap-south-1.amazonaws.com.evil.example",
        "file:///etc/passwd",
        "",
    ],
)
def test_signed_requests_only_go_to_api_gateway(url):
    with pytest.raises(ValueError, match="API Gateway"):
        NoticeApi(url)


def test_aws_requests_are_signed(monkeypatch):
    pytest.importorskip("botocore")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "FAKE-TEST-ID")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "fake-test-secret")
    url = "https://abc1.execute-api.ap-south-1.amazonaws.com/v1/schools/sanskriti/notices"
    headers = sign("POST", url, b"{}", {"Idempotency-Key": "k"}, "ap-south-1")
    assert "/ap-south-1/execute-api/aws4_request" in headers["Authorization"]
    assert "idempotency-key" in headers["Authorization"]
    assert "fake-test-secret" not in str(headers)
    assert NoticeApi("https://abc1.execute-api.ap-south-1.amazonaws.com")


# --- command line ---


def test_command_line_workflow(store, drafts, mock_api, monkeypatch, capsys):
    _, api = mock_api
    run = lambda *args: main(["--data-dir", str(store.data_dir), *args])  # noqa: E731
    monkeypatch.setenv("KSH_API_URL", api.base_url)

    monkeypatch.delenv("KSH_REVIEWERS", raising=False)
    assert run("confirm", "S20", "S20-F01", "--reviewer", REVIEWER) == 1
    monkeypatch.setenv("KSH_REVIEWERS", REVIEWER)
    assert run("confirm", "S20", "S20-F01", "--reviewer", REVIEWER) == 0
    assert run("publish", "S20", "--reviewer", REVIEWER) == 1
    settle_scope(store, "S20")
    review_carried(store, "S20")
    for command in ("show", "validate", "export", "submit"):
        assert run(command, "S20") == 0
    assert run("list") == 0
    capsys.readouterr()
    assert run("publish", "S20", "--reviewer", REVIEWER) == 0
    assert "MOCK API RESPONSE" in capsys.readouterr().out
    assert run("status", "S20") == 0


def test_submit_without_configuration_fails_clearly(store, drafts, monkeypatch, capsys):
    settle_scope(store, "S20")
    monkeypatch.delenv("KSH_API_URL", raising=False)
    assert main(["--data-dir", str(store.data_dir), "submit", "S20"]) == 1
    assert "KSH_API_URL" in capsys.readouterr().err
