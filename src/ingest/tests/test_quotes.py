"""Only the quotes behind API facts are published; the rest stay on the reviewer's computer."""

import json
import shutil

import pytest
from conftest import PDFS, REVIEWER, ROOT, URLS

from ingest.parser import RuleBasedExtractor
from ingest.review import review_fact
from ingest.store import ingest_notice
from ingest.validator import DraftInvalidError

PUBLISHED = {
    "S18": {"S18-F01", "S18-F04"},
    "S20": {"S20-F01", "S20-F02", "S20-F05", "S20-F06", "S20-F12"},
}


def saved(store, notice_id):
    return json.loads(store.draft_path(notice_id).read_text())


@pytest.mark.parametrize("notice_id", ["S18", "S20"])
def test_tracked_files_quote_only_the_seven_api_facts(notice_id):
    raw = json.loads((ROOT / "examples" / f"{notice_id}.json").read_text())
    assert {f["factId"] for f in raw["facts"] if f["evidence"]} == PUBLISHED[notice_id]
    for fact in raw["facts"]:
        assert fact["page"] == 1 and fact["anchor"]
        assert (fact["evidence"] is None) == ("evidenceSha256" in fact)
    assert raw["source"]["url"] == URLS[notice_id]


def test_saving_and_loading_loses_nothing(store, drafts):
    for notice_id, draft in drafts.items():
        assert store.load(notice_id) == draft
        text = store.draft_path(notice_id).read_text()
        for fact in draft.facts:
            assert (fact.evidence in text) == (fact.factId in PUBLISHED[notice_id])


def test_review_keeps_the_other_quotes_private(store, drafts):
    review_fact(store, "S20", "S20-F09", REVIEWER, "confirmed")
    raw = saved(store, "S20")
    assert {f["factId"] for f in raw["facts"] if f["evidence"]} == PUBLISHED["S20"]


def test_fresh_checkout_restores_quotes_from_the_pdf(store, drafts):
    shutil.rmtree(store.data_dir / "local")
    assert store.load("S20") == drafts["S20"]
    assert ingest_notice(store, RuleBasedExtractor(), "S20", PDFS["S20"], URLS["S20"])


def test_without_pdf_or_local_quotes_the_error_says_what_to_do(store, drafts):
    shutil.rmtree(store.data_dir / "local")
    (store.data_dir / "circulars" / PDFS["S20"]).unlink()
    with pytest.raises(DraftInvalidError, match="no local quote for S20-F03.*download the PDF"):
        store.load("S20")


def test_changed_local_quote_is_not_used(store, drafts):
    path = store.quotes_path("S20")
    path.write_text(path.read_text().replace("must wear", "may wear"))
    assert store.load("S20") == drafts["S20"]


def test_missing_quote_without_a_hash_is_still_an_error(store, drafts):
    raw = saved(store, "S20")
    raw["facts"][0]["evidence"] = None
    store.draft_path("S20").write_text(json.dumps(raw))
    with pytest.raises(DraftInvalidError, match="S20-F01.evidence"):
        store.load("S20")
