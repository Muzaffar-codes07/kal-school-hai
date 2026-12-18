"""The exported notice must be what Role A agreed to receive: contracts/notices/*.json."""

import json

import pytest
from conftest import ROOT, SCOPE, extract_fixture, fact, fixture_document, settle_scope

from ingest.contract import ContractError, carried_facts, to_contract
from ingest.review import export


def team_sample(notice_id):
    return json.loads((ROOT / "contracts" / "notices" / f"{notice_id}.json").read_text())


def by_id(notice):
    return {**notice, "clauses": sorted(notice["clauses"], key=lambda clause: clause["id"])}


@pytest.mark.parametrize("notice_id", ["S18", "S20"])
def test_export_equals_the_team_sample_once_scope_is_settled(store, drafts, notice_id):
    settle_scope(store, notice_id)
    assert by_id(export(store, notice_id)[1]) == by_id(team_sample(notice_id))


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
