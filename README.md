# Kal School Hai?

*"Is there school tomorrow?"* And everything after it: who goes in, which class, what moved, how to get there, and what to do now.

Schools send a notice, then another that changes it. The government issues an order. Fog rolls in, a road closes, a bus runs late. Kal School Hai? reads all of it for your area and turns it into one answer per child, with the line that says so and what you need to do. It keeps you up to date through the day, not just the night before.

Built for [Winter Hacks 2026](https://www.wemakedevs.org/aws/winter).

**Try it:** https://main.d2m1475z9zuogj.amplifyapp.com

**The demo** replays Wednesday 21 January 2026 with two real notices from Sanskriti School, Delhi. Kabir (Class VIII) goes back to campus, Mira (Class IV) stays hybrid, and a unit test moves to 22 January. If the older notice arrives last, the answer doesn't change. The children are fictional, and every simulated feed is labelled **Sample**.

| Family | One child | Home Screen widget |
|---|---|---|
| <img src="docs/images/family.png" width="240" alt="School plan: Kabir yes, on campus; Mira yes, hybrid classes; each with status, Sample label and How we decided"> | <img src="docs/images/child.png" width="240" alt="Kabir's page: yes, on campus, test moved to Thu 22 Jan with a class caution, school ended, notices and reasons"> | <img src="docs/images/widget.png" width="240" alt="iPhone Home Screen widget: School day, Kabir and Mira with tomorrow's plan and the moved unit test"> |

## Every case, not just "is it open?"

| What happens | What the parent sees |
|---|---|
| School open | "Yes, on campus", with start time and what to bring |
| Hybrid or online | "Yes, hybrid classes", and what the notice leaves open, such as which days |
| Closed: holiday, closure order, winter break | "No school", with the notice or order that says so |
| Different classes, different answers | One answer per child, by class: one goes in, the sibling stays home |
| A request, not a rule | "The school requests…" kept apart from what is required |
| Test or exam moved | New date first, old date struck through, plus a check that it covers your child's class |
| Timings changed | Revised start, dismissal and bus hours |
| An older notice arrives late | Nothing flips back: the newest reviewed notice wins |
| An official order disagrees with the school | "Official order differs" on every screen, and travel tips are held back until it's settled |
| A check fails or a source is down | Says which check failed, for which child. Never fills the gap with a guess |
| The notice is silent | "Unknown", never a made-up "usual day" |
| Offline or out of date | The last plan with its age, clearly marked |

## Keeps you informed all day

**Before school.** What to bring, a checklist you can tick, and heads-ups for your area: dense fog, cold wave, rain, poor air quality, a road closed near the school.

**Getting there.** Route and transport changes: a closed road ("check another way before you leave"), a delayed bus ("check with the transport desk"), revised bus timings. A map of the school's area, loaded only when you ask, from OpenStreetMap.

**During the day.** A live status per child: *Goes in → Attendance pending → Present → End unconfirmed → School ended*. Arrival is shown as confirmed only when the school reports it. No absence alert is never treated as proof.

**After school.** The next school day and its to-do list: "Tomorrow · Unit test moved to Thu, 22 Jan".

**When something changes.** Changes stay marked until you've seen them, in one stream for the family: *To do and alerts*, sorted by what needs you first.

## How we decided, and why

- **How we decided:** every answer shows the sources behind it and what each one did. The school notice *sets the answer*. Weather, roads and transport *change what you do*. District orders and local news are *checked, no change*, and some sources are *not available*. Fog means leave earlier, not "school's off".
- **Why?** beside each fact opens the exact source: *School notice of 20 January 2026 · Page 1 · Point 3*, with a link to the original PDF. Summaries are paraphrased; the notice is what counts.
- **Calendar:** the week ahead, with certainty in words: confirmed, expected, or unknown. Days further out fade, like a weather forecast.

## More for parents

- **Write to school:** a late, leave or question email per child, with reasons the app already knows and an optional spoken reason. You preview, edit and send it from your own mail. It's never sent for you.
- **Check a forwarded notice:** got a PDF on WhatsApp? Pick it, and the app tells you whether your plan already has it, or whether a newer notice replaces it. The file is read on the phone and never uploaded, and a forward never changes your plan.
- **Family setup:** add each child and their class in under a minute. It works with a keyboard and tells a screen reader what's missing.
- **Accessible:** status is always in words, never colour alone. Large text fits, and it works in dark mode, from phone to wide screen.

## The widget

A glance answers three things: what each child is doing, whether anything is wrong, and whether you need to act.

- **On the Home Screen of any phone:** open the site with `?view=widget` and use *Add to Home Screen*.
- **As a native iPhone widget:** [`demo/iphone-widget.js`](demo/iphone-widget.js) runs in the free [Scriptable](https://scriptable.app) app. Add it as a small, medium, large or Lock Screen widget. Its Parameter pins a replay time (`morning`, `school`, `dismissal`, `evening` or `07:35`). Tap a child to open their page.
- **Private by default:** names and answers stay hidden until you turn on *Show names*, so a locked phone shows "tap to view" instead.

## How it works

```
School notice (PDF) ──► read into clauses ──► a person reviews ──► published as a new revision
                                                                          │
   official orders · weather · air · roads · transport ──► advice         ▼
                                                     plan for each child, by class (AWS)
                                                                          │
                        parent screen · widget · calendar · reminders ◄───┘
```

Each publish creates a numbered revision in DynamoDB. A plan is only ever read from a saved revision, so the page, the Lambda log and the database share one request ID and one revision. An older notice published late can't undo a newer one.

## Tech stack

| Layer | Built with |
|---|---|
| Parent screen | Plain JavaScript (ES modules), HTML and CSS. No framework, no build step. Service worker for offline use, installable as a web app |
| Plan API | Node.js 22 on **AWS Lambda** (arm64) behind an **Amazon API Gateway** HTTP API, rate-limited |
| Storage | **Amazon DynamoDB** (on demand): revisioned plans and evidence |
| Hosting and deploy | **AWS Amplify Hosting** for the page, **AWS SAM / CloudFormation** for the stack, **Amazon CloudWatch Logs** |
| Reading notices | Python with pypdf and pydantic: notice PDFs into structured clauses for human review |
| Notice assistant | **Amazon Bedrock** (optional, off unless configured) |
| Maps and voice | OpenStreetMap tiles, opt-in. Browser speech recognition for spoken reasons |
| Widget | Web widget view, plus a native iPhone widget in Scriptable |
| Tests | `node:test` and contract checks (460+ tests), and integration checks against AWS |

The page, the API and the storage are live on AWS in Sydney. Both notices were reviewed and published there on 18 December 2026.

## Start here

You need Node.js 22 or newer.

```sh
npm ci                  # installs the packages
npm test                # checks the shared examples and the code
npm run mock -- after   # local API with example replies, at http://127.0.0.1:4174
npm run web             # in a second terminal: the page, at http://127.0.0.1:4175
```

On localhost, add `?now=2026-01-21T07:35` to replay any moment of the day, and `?view=widget` for the widget alone. [contracts/README.md](contracts/README.md) explains the requests and replies. [docs/TEAM.md](docs/TEAM.md) has everyone's tasks and deadlines.

## What's real and what's sample

The school notices are real and reviewed, and the AWS publication and replays are recorded. The family is fictional. Area feeds (weather, roads, transport, attendance) are simulated for the replay and always labelled **Sample**. Live PDF extraction is not demonstrated.

## Who owns what

| Owner | Area | Folders |
|---|---|---|
| A · Vedanshu | Decisions and API | `src/domain` `src/api` `contracts` |
| B · Shivam | Circulars and review | `src/ingest` `review` `examples` |
| C · Tuhin | Parent screen, widget and video | `web` `demo` |
| D · Muzaffar | AWS, storage and integration | `infra` `src/store` `tests/integration` |

## How we work

1. Pick your task from the [issues](https://github.com/Muzaffar-codes07/kal-school-hai/issues) and move it on the project board.
2. Start a short branch named after your role, such as `c/family-screen`.
3. Run `npm test`, then open a small pull request that says `Closes #<issue>`.
4. Ask the reviewer named for your role in [docs/TEAM.md](docs/TEAM.md).
5. If `main` breaks, fix it or undo the change before starting anything new.

To change anything in `contracts`, ask A first and update the example request and reply together.

**Never commit** AWS keys, `.env` files, original PDFs or real children's details.

AI assistants follow [AGENTS.md](AGENTS.md), which tells them to keep the issues and the board up to date.

## Sources

- [Sanskriti School notice, 18 January 2026](https://sanskritischool.edu.in/News2026/Jan/January18.pdf)
- [Sanskriti School notice, 20 January 2026](https://sanskritischool.edu.in/News2026/Jan/JAN%2020_School%20_Offline%20Class%20Advisory.pdf)
- [Sanskriti School notice, 14 December 2025](https://sanskritischool.edu.in/News2025/Dec/DECEMBER%2014%2C2025.pdf)

[docs/CREDITS.md](docs/CREDITS.md) credits the fonts, packages and people. [docs/WRITEUP.md](docs/WRITEUP.md) is the project write-up.

## License

[MIT](LICENSE). The school's notices, the fonts and the packages keep their own terms, see [docs/CREDITS.md](docs/CREDITS.md).

## AI tools used

- Claude Code
- Codex

Add any other tool you use here. The submission has to list them all.
