# Credits

For the submission (#22). Checked on 20 December 2026 against the repository, its Git history and the
sources linked here. All four team members confirmed their own lines on 19 December. Lines added after that say so.

## School notices

Three public notices from Sanskriti School, New Delhi. The demo replays the two from January 2026. They belong to the school. We link to them and don't
store the PDFs. `examples/` quotes the seven sentences behind the facts we use. The school isn't
involved in this project and hasn't endorsed it.

- [18 January 2026](https://sanskritischool.edu.in/News2026/Jan/January18.pdf)
- [20 January 2026](https://sanskritischool.edu.in/News2026/Jan/JAN%2020_School%20_Offline%20Class%20Advisory.pdf)
- [14 December 2025](https://sanskritischool.edu.in/News2025/Dec/DECEMBER%2014%2C2025.pdf)

## Fonts

These load from Google Fonts. All four use the SIL Open Font License 1.1. No font files are stored in this repository.

The parent screen:

- Outfit: Copyright 2021 The Outfit Project Authors ([licence](https://github.com/google/fonts/blob/main/ofl/outfit/OFL.txt))

The video cards:

- Atkinson Hyperlegible: Copyright 2020 Braille Institute of America, Inc. ([licence](https://github.com/google/fonts/blob/main/ofl/atkinsonhyperlegible/OFL.txt))
- Rozha One: Copyright (c) 2014, Indian Type Foundry ([licence](https://github.com/google/fonts/blob/main/ofl/rozhaone/OFL.txt))
- Stardos Stencil: Copyright (c) 2011, Vernon Adams ([licence](https://github.com/google/fonts/blob/main/ofl/stardosstencil/OFL.txt))

## Map

The map of the area around the school is an embedded page from [OpenStreetMap](https://www.openstreetmap.org/copyright),
© OpenStreetMap contributors, data under the Open Database License. It loads only when the parent asks for it. It shows no
route and no home.

## Packages

The exact versions, including indirect packages, are in `package-lock.json` and `src/ingest/uv.lock`.

| Package | Used for | Licence |
|---|---|---|
| `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb` | Storage | Apache-2.0 |
| `@aws-sdk/client-bedrock-runtime` | The optional Bedrock helper in v2, switched off | Apache-2.0 |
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

The copyright line is "Copyright (c) 2026 Kal School Hai? contributors".

| Person | MIT and the copyright line |
|---|---|
| Vedanshu | Agreed to both in the [approval of #49](https://github.com/Muzaffar-codes07/kal-school-hai/pull/49#pullrequestreview-6421366731) |
| Shivam | Added both in #49 |
| Muzaffar | Named MIT as the licence on [#22](https://github.com/Muzaffar-codes07/kal-school-hai/issues/22#issuecomment-7859445035). Agreed to the copyright line, 19 December 2026 |
| Tuhin | Agreed to both, 19 December 2026 |

## Who did what

Taken from the [task plan](TEAM.md) and the pull requests.

| Person | Role | Work |
|---|---|---|
| Vedanshu | A · Decisions and API | The decision rules, the plan, evidence and reviewer routes, and the v1 contract (#38); the acceptance checks and the check of the live run (#45, #14); the S20 evidence wording (#47); reviews of the storage and AWS work |
| Shivam | B · Circulars and review | Circular ingestion, fact extraction and validation, evidence traceability, review-client integration, testing and documentation (#2, #9, #43, #46, #49), including the human check of seven facts; reviews of #5, #7, #38 and #44 |
| Tuhin | C · Parent screen and video | The parent screen, "what changed" and the phone preview (#5, #7, #41); the video script, reader test plan and title cards (#6, #39, #42); the recording plan and evidence stills (#50) and the first cut of the video (#27) |
| Muzaffar | D · AWS, storage and integration | The repository, first contracts and mock; both stores and safe publishing (#1, #4, #44); the AWS stack and website hosting (#4, #8); reset, request log and live checks (#36, #48); deployment and the live publication; project board; most pull request reviews |

Added on 20 December from the pull requests behind the live page, after the lines above were confirmed:

- Tuhin built the new parent screen (#78 to #92).
- Shivam corrected the Hindi wording of the late and leave letters Tuhin had written, and added the Question letter and the
  sample marks (#101, with one fix by Tuhin). Native-speaker validation of the Hindi is pending, so the page hides it.
- Vedanshu reviewed #92 and #101, and merged both.

Added on 20 December for the later build `4f30bff`. **Each person still has to confirm their own line:**

- Tuhin built the later parent page work (#93 to #97, #103, #105, #106, #110, #115, #116).
- Vedanshu built the v2 API (#100, with three commits by Shivam, among them the separate stack) and added #117.
- Muzaffar fixed v2 after review (#112), published the page and deployed the separate v2 stack.
- Shivam is preparing the winter notices from more schools (#102, not merged, offline test data).

| Person | Line above | Full name for the submission |
|---|---|---|
| Vedanshu | Confirmed in the approval of #49 | Vedanshu Nishad |
| Shivam | Confirmed by Shivam, 19 December 2026 | Shivam Jaiswal |
| Tuhin | Confirmed by Tuhin, 19 December 2026 | Tuhin Samanta |
| Muzaffar | Confirmed by Muzaffar, 19 December 2026 | Mohammed Muzaffar |

## AI

**In the product: none.** The notices are read by fixed rules in `src/ingest/ingest/parser.py`, and a person checks
the facts. No AI model is called by the website, the API or the review client.

**For building it:**

| Tool | Who | Evidence |
|---|---|---|
| Claude Code | Muzaffar, Shivam, Tuhin | Their pull requests say so. Muzaffar's commits name the model Claude Opus 5.5 |
| Codex | Tuhin | Pull requests #6, #7, #40, #41 and #50 |
| Codex | Vedanshu | Backend engineering, tests and reviews (#38, #45, #47), as Vedanshu wrote in the review of #46 |
| Codex | Shivam | Confirmed by Shivam, 19 December 2026 |
| Codex | Muzaffar | Confirmed by Muzaffar, 19 December 2026 |
| ChatGPT | Shivam | Reviews of drafts and reports, 20 December 2026 |

**Not used, although the name appears in our history:**

- GitHub Copilot: asked for reviews, for example of #38, #45, #47 and #101, but each time it stopped because the quota was used up.
- Gemini and Cursor: only named in our instructions for AI assistants (`GEMINI.md`, `AGENTS.md`).
- Amazon Bedrock: `main` has code for an optional helper in v2. It is switched off, and its tests only simulate Bedrock.
  It has never drafted a fact for this project.

**In the video: no AI-generated images, voice or music.** The narration will be Tuhin's own voice. Confirmed by Tuhin,
19 December 2026.

## AWS services

In `infra/template.yaml`: Amplify Hosting, API Gateway (HTTP API), Lambda, DynamoDB, CloudWatch Logs and IAM sign-in,
deployed with AWS SAM and CloudFormation in Sydney (`ap-southeast-2`). The separate v2 stack (`infra/v2-template.json`) uses
Lambda, DynamoDB, API Gateway, CloudWatch Logs and IAM. The live page doesn't use it. DynamoDB Local was used for tests.
