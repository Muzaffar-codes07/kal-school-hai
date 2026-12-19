# Credits

For the submission (#22). Checked on 18 December 2026 against the repository, its Git history and the
sources linked here. Lines marked **PENDING CONFIRMATION** need an answer from the person named.

## School notices

Three public notices from Sanskriti School, New Delhi. They belong to the school. We link to them and don't
store the PDFs. `examples/` quotes the seven sentences behind the facts we use. The school isn't
involved in this project and hasn't endorsed it.

- [18 January 2026](https://sanskritischool.edu.in/News2026/Jan/January18.pdf)
- [20 January 2026](https://sanskritischool.edu.in/News2026/Jan/JAN%2020_School%20_Offline%20Class%20Advisory.pdf)
- [14 December 2025](https://sanskritischool.edu.in/News2025/Dec/DECEMBER%2014%2C2025.pdf)

## Fonts

The parent screen and the video cards load these from Google Fonts. All three use the SIL Open Font License
1.1. No font files are stored in this repository.

- Atkinson Hyperlegible: Copyright 2020 Braille Institute of America, Inc. ([licence](https://github.com/google/fonts/blob/main/ofl/atkinsonhyperlegible/OFL.txt))
- Rozha One: Copyright (c) 2014, Indian Type Foundry ([licence](https://github.com/google/fonts/blob/main/ofl/rozhaone/OFL.txt))
- Stardos Stencil: Copyright (c) 2011, Vernon Adams ([licence](https://github.com/google/fonts/blob/main/ofl/stardosstencil/OFL.txt))

## Packages

The exact versions, including indirect packages, are in `package-lock.json` and `src/ingest/uv.lock`.

| Package | Used for | Licence |
|---|---|---|
| `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb` | Storage | Apache-2.0 |
| `@smithy/signature-v4` | Signing the live race check (tests only) | Apache-2.0 |
| `pydantic` | Checking the review records | MIT |
| `pypdf` | Reading the text of the PDFs | BSD-3-Clause |
| `botocore`, with `awscrt` (optional) | Signing reviewer requests | Apache-2.0 |
| `pytest`, `jsonschema`, `ruff`, `mypy` | Tests and checks only | MIT |

The indirect Node packages use Apache-2.0, MIT or 0BSD. The parent screen uses no JavaScript packages.

## Our licence

The team chose the [MIT License](../LICENSE) for this project's own code and documents. It doesn't cover work that
belongs to others: the school's notices and the sentences quoted from them in `examples/`, the fonts, and the packages
above, which keep their own licences.

**PENDING CONFIRMATION (everyone):** the copyright line names "Kal School Hai? contributors". Should it list our full names
instead?

## Who did what

Taken from the [task plan](TEAM.md), merged pull requests and open ones.

| Person | Role | Work |
|---|---|---|
| Vedanshu | A · Decisions and API | The decision rules, the plan, evidence and reviewer routes, and the v1 contract (#38); the acceptance checks and the check of the live run (#45, #14); the S20 evidence wording (#47); reviews of the storage and AWS work |
| Shivam | B · Circulars and review | Reading the notices, the checks against the PDFs, the review client and the human check of seven facts (#2, #9, #43, #46, #49); reviews of #7, #38 and #44; this page and the write-up |
| Tuhin | C · Parent screen and video | The parent screen, "what changed" and the phone preview (#5, #7, #41); the video script, reader test plan and title cards (#6, #39, #42) |
| Muzaffar | D · AWS, storage and integration | The repository, first contracts and mock; both stores and safe publishing (#1, #4, #44); the AWS stack and website hosting (#4, #8); reset, request log and live checks (#36, #48); deployment and the live publication; project board; most pull request reviews |

| Person | Line above | Full name for the submission |
|---|---|---|
| Vedanshu | Confirmed in the review of #46. #47 and the live run were added later: PENDING CONFIRMATION | PENDING CONFIRMATION |
| Shivam | Matches the pull requests and reviews on GitHub. PENDING CONFIRMATION | PENDING CONFIRMATION |
| Tuhin | PENDING CONFIRMATION | PENDING CONFIRMATION |
| Muzaffar | PENDING CONFIRMATION | PENDING CONFIRMATION |

## AI

**In the product: none.** The notices are read by fixed rules in `src/ingest/ingest/parser.py`, and a person checks
the facts. No AI model is called by the website, the API or the review client.

**For building it:**

| Tool | Who | Evidence |
|---|---|---|
| Claude Code | Muzaffar, Shivam, Tuhin | Their pull requests say so. Muzaffar's commits name the model Claude Opus 5.5 |
| Codex | Tuhin | Pull requests #6, #7, #40 and #41 |
| Codex | Vedanshu | Backend engineering, tests and reviews (#38, #45, #47), as Vedanshu wrote in the review of #46 |

**Not used, although the name appears in our history:**

- GitHub Copilot: asked for reviews of #38, #45 and #47, but each time it stopped because the quota was used up.
- Gemini and Cursor: only named in our instructions for AI assistants (`GEMINI.md`, `AGENTS.md`).
- Amazon Bedrock: planned for reading notices (#20). Not started.

**PENDING CONFIRMATION:**

- **Tuhin:** was any AI tool used for the video, its voice, music or images?
- **Everyone:** any other tool, including chat assistants, counts and must be listed.

## AWS services

In `infra/template.yaml`: Amplify Hosting, API Gateway (HTTP API), Lambda, DynamoDB, CloudWatch Logs and IAM sign-in,
deployed with AWS SAM and CloudFormation in Sydney (`ap-southeast-2`). DynamoDB Local was used for tests.
