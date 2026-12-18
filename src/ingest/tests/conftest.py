import shutil
from pathlib import Path

import pytest

from ingest.contract import carried_facts
from ingest.parser import RuleBasedExtractor
from ingest.pdf_extractor import SourceDocument, split_blocks
from ingest.review import main, parse_assignments, review_fact
from ingest.store import Store, ingest_notice

SECRET = "arn:aws:iam::000000000000:user/LEAK"  # invented; must never be printed
ROOT = Path(__file__).resolve().parents[3]
CIRCULARS = ROOT / "examples" / "circulars"
PDFS = {"S18": "January18.pdf", "S20": "JAN 20_School _Offline Class Advisory.pdf"}
_SITE = "https://sanskritischool.edu.in/News2026/Jan"
URLS = {
    "S18": f"{_SITE}/January18.pdf",
    "S20": f"{_SITE}/JAN%2020_School%20_Offline%20Class%20Advisory.pdf",
}

# The originals are not committed (team rule), so tests that read them need a local download.
needs_pdfs = pytest.mark.skipif(
    any(not (CIRCULARS / name).exists() for name in PDFS.values()),
    reason="download the circulars first, see review/README.md",
)

# TEST FIXTURE: invented wording, not a Sanskriti School notice.
FIXTURE_TEXT = """EXAMPLE TEST SCHOOL
Test Address

Dear Parents,          {date}

{body}

Regards
Test Person
Example Test School
"""


def fixture_document(body, date="March 3, 2031"):
    blocks = split_blocks(1, FIXTURE_TEXT.format(body=body, date=date))
    return SourceDocument(
        "fixture.pdf", "https://example.com/fixture.pdf", "0" * 64, 1, tuple(blocks)
    )


def extract_fixture(body, date="March 3, 2031"):
    return RuleBasedExtractor().extract(fixture_document(body, date), "T1")


@pytest.fixture(autouse=True)
def no_retry_pause(monkeypatch):
    monkeypatch.setattr("ingest.api_client.RETRY_WAIT_SECONDS", 0)


@pytest.fixture
def store(tmp_path):
    """A throwaway folder with the real PDFs, so tests never touch examples/."""
    if not all((CIRCULARS / name).exists() for name in PDFS.values()):
        pytest.skip("download the circulars first, see review/README.md")
    shutil.copytree(CIRCULARS, tmp_path / "circulars")
    return Store(tmp_path)


@pytest.fixture
def drafts(store):
    return {
        notice_id: ingest_notice(store, RuleBasedExtractor(), notice_id, file, URLS[notice_id])
        for notice_id, file in PDFS.items()
    }


def fact(draft, value):
    matches = [item for item in draft.facts if item.value == value]
    assert len(matches) == 1, f"{value}: {len(matches)} facts"
    return matches[0]


REVIEWER = "test-reviewer"
NOTE = "TEST NOTE, not a real clarification from the school"

# What the team's samples in contracts/notices assume but the circulars do not print.
SCOPE = {
    "S18": {"AFTER_OFFLINE_CLASSES_RESUME": ["grade=VIII", "previousDates=2026-01-19,2026-01-21"]},
    "S20": {
        "REQUESTED_TO_SEND_WARDS": ["grade=I,II,III,IV,V"],
        "REGULAR_TIMINGS": ["grade=I,II,III,IV,V,VI,VII,VIII,IX,XI"],
        "RESCHEDULED": ["grade=VIII"],
    },
}


def settle_scope(store, notice_id):
    """Play the reviewer who supplies the missing scope. Nobody has really decided this."""
    for value, changes in SCOPE[notice_id].items():
        fact_id = fact(store.load(notice_id), value).factId
        review_fact(
            store, notice_id, fact_id, REVIEWER, "corrected", NOTE, parse_assignments(changes)
        )


def review_carried(store, notice_id):
    for item in carried_facts(store.load(notice_id)):
        if item.reviewStatus != "reviewed":
            review_fact(store, notice_id, item.factId, REVIEWER, "confirmed", NOTE)


@pytest.fixture
def terminal(tmp_path, monkeypatch, capsys):
    """Runs one API command for S20 and returns everything it printed.

    Building a request needs the PDFs, so `submit` and `publish` send a fixed one here.
    """
    monkeypatch.setenv("KSH_REVIEWERS", "tester")
    monkeypatch.setattr("ingest.review.submit", lambda _, api, __: api.submit_draft({}))
    monkeypatch.setattr(
        "ingest.review.publish", lambda _, api, name: api.request_publication(name, 1, 1, ["x"])
    )

    def run(url, command="status"):
        monkeypatch.setenv("KSH_API_URL", url)
        reviewer = ["--reviewer", "tester"] if command == "publish" else []
        code = main(["--data-dir", str(tmp_path), command, "S20", *reviewer])
        shown = capsys.readouterr()
        return code, shown.out, shown.err

    return run
