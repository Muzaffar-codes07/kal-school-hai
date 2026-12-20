# Review

Owner: B. A private command for checking what was read from a circular before it goes to the API.

You need [uv](https://docs.astral.sh/uv/). Run everything from the repo root.

## Set up

The original PDFs are never committed. Download them once; git ignores the folder.

```sh
mkdir -p examples/circulars
S=https://sanskritischool.edu.in/News2026/Jan
curl -fo "examples/circulars/January18.pdf" "$S/January18.pdf"
curl -fo "examples/circulars/JAN 20_School _Offline Class Advisory.pdf" "$S/JAN%2020_School%20_Offline%20Class%20Advisory.pdf"

uv sync --project src/ingest
alias review='uv run --project src/ingest notice-review'
export KSH_REVIEWERS=<your-name>      # comma-separated list of allowed names
```

Each record stores the SHA-256 of its PDF, so `validate` fails if the school ever changes the file.

`examples/*.json` quotes only the seven facts that go to the API. For the others it holds the page, the
block and a hash of the quote. The tool restores those quotes from your PDFs or from `examples/local/`,
which git ignores, so `show` always prints all of them. Do not commit that folder.

## Review a notice

```sh
review list
review show S20
review confirm S20 S20-F01 --reviewer <your-name>
review correct S20 S20-F12 --set grade=VIII --reviewer <your-name> --note "<who confirmed it>"
review flag S20 S20-F13 --reviewer <your-name> --note "<what is unclear>"
review validate S20
review export S20                     # the notice in the format of contracts/notices
```

`--set FIELD=null` clears a field, and list fields take commas. `confirm` and `correct` work only
if the result still matches the PDF; anything you add that is not printed stays visible as a warning.

### Where the dates come from

| Kind | Where it is | Example |
|---|---|---|
| Printed in the circular | `evidence`, `eventDate`, `previousDates` | S20 moves the tests to 22 January |
| Start and end of one instruction | `effectiveDate`, `effectiveUntil` | S18: from 19 January, "until further notice" |
| The team's replay window | `REPLAY_WINDOW` in `src/ingest/ingest/contract.py` | `through` is 22 January |

Starts and ends are read from the circular or added by a named reviewer. If one is unknown it stays
`null`, and only the export fills it in from the replay window, because the team format requires both.
**The window's last day is not an expiry date from the school.** `export` lists every date it took from
the window. A fact with its own dates keeps them, even after 22 January.

A fact is refused if it ends before it starts, or if its test date is outside its own dates. The export
also refuses a clause that would never apply, such as one that starts after the window with no known end.

## Send it

```sh
export KSH_API_URL=https://<id>.execute-api.ap-southeast-2.amazonaws.com
uv sync --project src/ingest --extra aws   # signs requests with your own `aws login`
review submit S20
review publish S20 --reviewer <your-name>
review status S20
```

`publish` refuses unless every fact it sends is reviewed and the API holds exactly that draft. It then sends
`reviewedClauses`: the clause ID of each reviewed fact, for that draft version. The API checks the list
again. If a draft changes, it needs a new review and a new `submit`.

The API records the **AWS sign-in** that published, not the name in `--reviewer`. The name of the person who
checked each fact is in `examples/*.json`. If a reply gets lost, run `review status S20` before anything else.
[docs/ROLE_B_HANDOFF.md](../docs/ROLE_B_HANDOFF.md) explains each error code.

To practise, run `uv run --project src/ingest python src/ingest/tests/mock_api.py` and use
`KSH_API_URL=http://127.0.0.1:8099`. It is a **mock**: nothing is published. Work on a copy with
`review --data-dir <copy of examples> ...` so that practice decisions stay out of the real records.

## Import a PDF

```sh
review ingest S20 "JAN 20_School _Offline Class Advisory.pdf" --url "<public address>"
```

An import never replaces reviewed work. If it fails, the old record stays and `list` shows the failure.

## Tests

```sh
cd src/ingest && uv run pytest && uv run ruff check . && uv run mypy
```

Tests that read the PDFs are skipped, with a message, until you download them.

## When a parent forwards a notice (#72)

A forward never changes a plan. The app compares the file on the phone, and nothing is sent. These are the states
B uses if a forward reaches review, and what the parent sees:

| State | When | Parent sees | B does |
|---|---|---|---|
| Known, unchanged | SHA-256 matches a reviewed notice, and its clauses are in the plan | Already in your plan | Nothing |
| Known, superseded | SHA-256 matches, and a later notice replaced some or all of it | Partly replaced, or Replaced, for the classes concerned | Nothing |
| Duplicate | Same SHA-256 as a file already in the queue | The answer already given | Link it to the first one |
| New, awaiting verification | No match | Not recognised | Find the original on the school's or authority's own site |
| New, verified | The original was found there, and its clauses were reviewed | Nothing until it is published | The normal review above, then `submit` and `publish` |
| Incomplete or unreadable | Missing pages, a photo, or no text | Unable to check | Ask for nothing from the parent. Look for the original |
| Untrusted or conflicting | Same name but other contents, or it contradicts a reviewed notice | Not recognised | Keep it out of the plan. Ask the school |

- **Only a verified fingerprint can say a file was altered.** With no reference SHA-256, the answer is Unable to check.
- Check the issuer, campus, school year, printed date, classes, dates in force and any later notice. A matching name or
  number proves nothing.
- A news story can lead to an original. It can't stand in for one.
- A school year isn't always April to March. DAV New Shimla starts its 2025-26 session in February.
- Never put a forwarded file, its text, a chat or a family's details in git, an issue or a log.
