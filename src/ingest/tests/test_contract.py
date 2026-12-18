"""The exported notice must be what Role A agreed to receive: contracts/notices/*.json."""

import json

import pytest
from conftest import (
    REVIEWER,
    ROOT,
    SCOPE,
    extract_fixture,
    fact,
    fixture_document,
    review_carried,
    settle_scope,
)
from mock_api import running_mock

from ingest.api_client import ApiError, NoticeApi
from ingest.contract import ContractError, carried_facts, to_contract
from ingest.review import ReviewError, export, parse_assignments, publish, review_fact, submit


def team_sample(notice_id):
    return json.loads((ROOT / "contracts" / "notices" / f"{notice_id}.json").read_text())


def by_id(notice):
    return {**notice, "clauses": sorted(notice["clauses"], key=lambda clause: clause["id"])}


@pytest.mark.parametrize("notice_id", ["S18", "S20"])
def test_export_equals_the_team_sample_once_scope_is_settled(store, drafts, notice_id):
    settle_scope(store, notice_id)
    assert by_id(export(store, notice_id)[1]) == by_id(team_sample(notice_id))


def test_a_wrong_field_is_corrected_before_it_is_published(store, drafts):
    """Issue #19. S20 names no class for the buses, so no check can notice that some are missing."""
    settle_scope(store, "S20")
    review_carried(store, "S20")
    buses = fact(drafts["S20"], "REGULAR_TIMINGS").factId

    def set_classes(classes):
        changes = parse_assignments([f"grade={classes}"])
        review_fact(store, "S20", buses, REVIEWER, "corrected", "test", changes)

    with running_mock() as (server, url):
        api = NoticeApi(url)
        set_classes("VI,VII,VIII,IX,XI")
        assert submit(store, api, "S20")["draftVersion"] == 1

        set_classes("I,II,III,IV,V,VI,VII,VIII,IX,XI")
        with pytest.raises(ReviewError, match="different draft"):
            publish(store, api, "S20")
        assert submit(store, api, "S20")["draftVersion"] == 2
        clauses = [clause["id"] for clause in team_sample("S20")["clauses"]]
        with pytest.raises(ApiError, match="STALE_DRAFT"):
            api.request_publication("S20", 1, 0, clauses)
        assert server.published == {}

        publish(store, api, "S20")
        assert by_id(server.published["S20"]) == by_id(team_sample("S20"))


@pytest.mark.parametrize("notice_id", ["S18", "S20"])
def test_scope_that_is_not_printed_is_never_filled_in(store, drafts, notice_id):
    with pytest.raises(ContractError) as caught:
        export(store, notice_id)
    for value in SCOPE[notice_id]:
        assert fact(drafts[notice_id], value).factId in str(caught.value)


def test_facts_without_a_contract_topic_stay_private(drafts):
    carried = {item.category for item in carried_facts(drafts["S20"])}
    assert carried == {"lessons", "unit_test", "transport", "junior_request"}


def test_unknown_notice_has_no_agreed_dates():
    body = "All classes from VI to IX will be held in offline mode from tomorrow, March 4, 2031."
    with pytest.raises(ContractError, match="no covered dates are agreed for T1"):
        to_contract(extract_fixture(body), fixture_document(body))
