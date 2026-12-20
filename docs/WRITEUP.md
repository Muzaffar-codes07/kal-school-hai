# Kal School Hai? Project write-up

For the submission (#21, #22), updated on 20 December 2026.

| Release | |
|---|---|
| Live page | https://main.d2m1475z9zuogj.amplifyapp.com, built from commit `69241d8` |
| API and storage | commit `cefb7f7`, on AWS in Sydney |
| Plan shown | revision 2 |

Everything below describes this release unless it says otherwise. [Built, but not in this release](#built-but-not-in-this-release)
lists later work that the live page doesn't have.

## The problem

In winter, Delhi's bad air changes school plans overnight. On 18 January 2026, Sanskriti School wrote that
Nursery to IX and XI would have hybrid lessons from the next day. Two days later, a second notice brought
VI to IX and XI back to campus, kept Nursery to V hybrid, and moved some unit tests to 22 January.

Our users are parents, above all those with children in different classes. The evening before, they have to work out
which notice counts, for which child, and for which day. It gets harder when an old notice is forwarded again after
the new one.

## What we built

Kal School Hai? ("Is there school tomorrow?") turns the notices into one answer per child. Our demo replays
21 January 2026 with two fictional children:

- **Kabir, Class VIII:** goes in. The unit test moved from 21 to 22 January. The notice says "Middle and Senior classes",
  and we read that as including Class VIII. The page asks the parent to check it.
- **Mira, Class IV:** has a hybrid day. The school *requests* that juniors come in, and the page says it is a request.

Every fact from a notice has a "Why?" that names the notice, the page and the paragraph, and links to the original PDF.
Where the notice is silent, the page says so. No pickup time is printed, so none is shown.

### Campus, hybrid and online days

| The notices say | The page says |
|---|---|
| Lessons on campus | "Goes in", or "Goes in for the test" |
| Hybrid mode | "Hybrid day". The notice doesn't say who attends on which day, and the page says that too |
| A test date, but not whether this child sits it | "Check timetable" |
| Nothing for this class, or two instructions that disagree | "Check with school" |

There is no "online only" answer in this release, because neither January notice orders one.

### What else a parent can do

- **Set up their own family** of one to five children. Nicknames stay in the browser. Only the class, the lesson and test
  answers, the test date and a one-letter reference go to the API.
- **See what changed** since the last plan they opened, in words, with the old value beside the new one.
- **Write to school.** The page drafts a Late, Leave or Question letter in English or Hindi. The parent edits it, then
  copies it or shares it to their own app. Nothing is sent from the page. On browsers that support it, the reason can be
  spoken, after a notice that the browser's provider may receive the voice.
- **Keep reminders, a calendar and a small widget page.** The widget hides names and answers until the parent allows them.
- **See how old the answer is.** If the service can't be reached, the page shows the last checked plan with its age, or
  "Unknown" if it has none.

What to bring, school times and the weather and road alerts are **sample data**, and the page marks them "Sample".
A letter that uses a sample reason carries a line saying so.

## How it works

1. **Read.** A command splits the PDF into numbered blocks, and fixed rules turn known sentences into facts. No AI
   model is used. A sentence the rules don't know is listed and stops publication.
2. **Check.** Each fact is a small record: topic, value, classes, dates, and the exact sentence, page and block it
   came from. The tool reads that sentence again and refuses a fact that contradicts it. The PDF's SHA-256 is
   stored, so a changed file is noticed.
3. **Review.** A person compares the facts with the original and can confirm, correct or flag each one. If a notice
   leaves something open, the person's choice is saved with their name and a note, and stays visible as a warning.
4. **Publish.** The review client sends the draft, and the API gives it a version number. To publish, the client must
   name every clause that was reviewed, for that exact version. A missing, extra or repeated clause, or an older
   version, is refused. A corrected draft gets a new version, so the wrong one can't be published any more.
5. **Decide.** Notices of the same school and series are compared by issue date. For each class, topic and original test
   date, the latest one that applies wins. If two equally recent notices disagree, the plan says so and cites both.
6. **Show.** All children are answered from the same saved revision.

**Forwarded notices.** The order in which notices arrive doesn't matter, so an old notice that arrives late can't undo a
newer one. A parent can't yet check a forwarded PDF on the live page. That is built, but not in this release.

Publishing is safe to repeat. If a reply gets lost, the same request returns the same receipt and publishes nothing
new. If two people publish at once, one wins and the other is told to look again.

## How AWS is used

```text
Parent's browser ──> Amplify Hosting (the page)
        └──────────> API Gateway ──> Lambda ──> DynamoDB (current plan, every revision, drafts, receipts)
Reviewer's client ─> API Gateway, AWS sign-in required ──> the same Lambda
                                      └──> CloudWatch Logs (request ID and revision)
```

- **Amplify Hosting** serves the parent page.
- **API Gateway** receives requests and limits their rate. The reviewer routes need an AWS (IAM) sign-in. The family
  routes don't.
- **Lambda** runs the decision and publishing code on Node.js 22.
- **DynamoDB** keeps the current plan, every earlier revision, the drafts and the receipts. One transaction
  saves a publication completely or not at all.
- **CloudWatch Logs** keeps the request ID and the plan revision for seven days, and no family details.

The stack is one AWS SAM template, deployed with CloudFormation in Sydney (`ap-southeast-2`). The API and storage have
been live since 18 December 2026. Muzaffar published the 18 January notice there first, and the 20 January notice at
22:17 IST, with Shivam's review client.

**The rest of the stack.** The page is plain HTML, CSS and JavaScript with no packages. The API is JavaScript on Node.js
and uses the AWS SDK. The notice reader and review client are Python, with `pypdf` and `pydantic`.

## Security and privacy

- **No accounts and no names.** The page never sends a nickname. Reminders, ticks and settings stay in the browser, and
  "Clear this device" removes them.
- **Letters aren't kept.** A draft isn't saved or sent by the page, and it is cleared after it is copied or shared.
- **Only listed reviewers can publish.** Anyone else gets a 403.
- **Small permissions.** The function can read, write and update items in its own table, and nothing else there.
- **The children are fictional.** No PDFs are stored in this repository. It links to the school's public files.

## AI tools we used

| Tool | Who |
|---|---|
| Claude Code | Muzaffar, Shivam, Tuhin |
| Codex | Muzaffar, Shivam, Tuhin, Vedanshu |
| ChatGPT | Shivam, to review drafts and reports |

They helped us build the project. The released product itself uses no AI model: fixed rules read the notices, and a
person checks the facts. [CREDITS.md](CREDITS.md) has the details.

The video has no AI-generated images, voice or music.

## Who vouches for a fact

Shivam checked seven facts against the original notices: two in the 18 January notice and five in the
20 January notice. These are all the facts the demo uses. The other 17 facts we extracted have not been
reviewed, and they are never sent to the API.

The saved revision records the AWS sign-in that published, the clauses, the draft version and the server's
time. Both notices were published from Muzaffar's sign-in, so Muzaffar is recorded there as the publisher, not
Shivam. The name of the person who checked the facts is in the review records in [`examples/`](../examples). These
records show who vouched for a fact. They can't prove that someone read the PDF.

Shivam also read and accepted the Hindi wording of the letters.

## Limits

- **Which classes: our reading in four places.** Class applicability is based on the team's interpretation of the
  sample data, not explicitly stated in the original school circular.

  | Fact | What the school wrote | Our reading |
  |---|---|---|
  | Tests wait until classes are offline again (18 January) | No classes named | Class VIII |
  | Request to send children | "junior classes" | Classes I to V |
  | Buses run at regular timings | No classes named | Classes I to IX and XI |
  | Tests move to 22 January | "Middle and Senior classes" | Class VIII |

- **A replay, not a live service.** The page answers for 21 January 2026 only. The API's replay ends on 22 January. That
  is the end of our data, not a date on which the school's rules end.
- **Three notices from one school.** The API accepts only these. The rules know the wording of the two January notices.
  The December notice isn't part of the demo. No person has reviewed its facts, so we make no claim about them.
- **Government orders aren't used yet.** The answer comes from the school's notices only.
- **No OCR.** A scanned PDF is refused. We haven't measured extraction on other notices, so we claim no accuracy.
- **Missing classes can slip through.** Where a notice names no class, neither the review tool nor the API can notice
  that one was left out. The tool shows a warning, and the reviewer has to check.
- **Alerts need an open page.** They are opt-in and only appear when the page itself finds a newer plan.
- **Voice input has a known fault.** Words that arrive just after Stop or Clear can still appear in the reason. The
  parent sees and can edit the letter before it leaves the page. The fix isn't in this release.
- **Shivam has not checked the AWS account independently.** Muzaffar ran the checks on AWS, and Vedanshu and Tuhin
  confirmed those named below.
- **The newest review client has only read from AWS.** Both notices were published with the version before it.
- **Unknown stays unknown.** The notices give no pickup time, no end date for hybrid lessons, and no detail on who
  attends on which hybrid day.

## What has been tested

On 20 December, a fresh copy of this repository, downloaded without signing in, passed its tests: 225 of 226 for the
page, API and storage, with the live AWS test skipped, and 169 for the notice reader. Another 160 notice-reader checks
were skipped, because most of them need original PDFs that we don't store here.

Below, **on one computer** means automated tests or a local run with a simulated sign-in. **On AWS** means the deployed
service. Muzaffar ran those checks on 18 and 19 December, unless the table says otherwise. Vedanshu separately confirmed
both publication orders, the sources and the plan on the live page. The checks are recorded in
[#14](https://github.com/Muzaffar-codes07/kal-school-hai/issues/14),
[#21](https://github.com/Muzaffar-codes07/kal-school-hai/issues/21),
[#31](https://github.com/Muzaffar-codes07/kal-school-hai/issues/31),
[#32](https://github.com/Muzaffar-codes07/kal-school-hai/issues/32) and
[#33](https://github.com/Muzaffar-codes07/kal-school-hai/issues/33).

| Claim | On one computer | On AWS | Still open |
|---|---|---|---|
| The seven facts match the notices | Shivam checked them against the PDFs. On 20 December the school's two public January files were still identical to the reviewed ones | On 20 December the live plan was identical to the agreed example | The other 17 facts, which aren't shown |
| Source links open the right notice | Each cited page and paragraph holds the quoted sentence | All seven sources are served with the right revision. On the earlier page, Tuhin [opened each link](https://github.com/Muzaffar-codes07/kal-school-hai/issues/21#issuecomment-7849954665), and all six led to the 20 January PDF | |
| The service is deployed | | The page is `69241d8`, published on 20 December. Its uploaded code files match that commit. API and storage are `cefb7f7` | |
| Review and publish work | The real client against the real API code | Muzaffar published 18 January as revision 1 and 20 January as revision 2, with the signed review client | The newest client hasn't submitted or published on AWS |
| A wrong field can be corrected before publishing | A bus fact without Classes I to V was sent, corrected and sent again. Only the corrected version could be published | Not tried on the live site, on purpose ([#19](https://github.com/Muzaffar-codes07/kal-school-hai/issues/19)) | |
| A late old notice changes nothing | Both orders | 18 then 20 January on the live site, and 20 then 18 January on a separate stack, end with the same plan | |
| Callers without permission can't publish | Missing and unlisted sign-ins are refused | Callers who aren't signed in get 403. Checked again on 20 December | |
| Repeated and competing publications are safe | Retries add no revision. Of two writers at the same moment, one wins | Both notices targeted revision 0. One was accepted and one refused, and repeating them added nothing. This ran on a separate stack with the same API code. The AWS logs show that the two requests did not overlap, so this isn't proof for two requests at the same moment on AWS. [Signed off by Vedanshu](https://github.com/Muzaffar-codes07/kal-school-hai/issues/32#issuecomment-7860132226) from the posted results | Two overlapping publications on AWS |
| A request can be followed through AWS | | The request ID on the page matches the Lambda log, and its revision matches DynamoDB. [Approved by Vedanshu](https://github.com/Muzaffar-codes07/kal-school-hai/issues/33#issuecomment-7860138499) | |
| Parents understand the page | | | **PENDING:** Tuhin's reader test. No result yet: it needs three readers' answers and times ([#26](https://github.com/Muzaffar-codes07/kal-school-hai/issues/26)) |

## Built, but not in this release

This work is public in the repository. None of it is on the live page or in the live API.

| Work | Where | State |
|---|---|---|
| Check a forwarded PDF on the phone, without uploading it. Show news and official orders beside the school's answer | [`v2` branch](https://github.com/Muzaffar-codes07/kal-school-hai/tree/v2) | Merged there, using sample data |
| More schools, online-only days, holidays and government orders in the API. An optional Amazon Bedrock helper that drafts facts for a reviewer | [#100](https://github.com/Muzaffar-codes07/kal-school-hai/pull/100) | Open. Not deployed. Bedrock has only been simulated |
| Winter notices from more schools and districts: 44 quoted instructions and 50 test cases | [#102](https://github.com/Muzaffar-codes07/kal-school-hai/pull/102) | Open draft |

The 50 cases are development tests. Claude wrote their expected answers, and nobody has checked them all independently, so
they say nothing about accuracy on a new school.

## What comes next

1. Review and release the work above.
2. Test on schools nobody has used during development, with the expected answers written by a person first.
3. Keep the original notices in private storage, so a source survives if a school removes it.
4. Replace the sample school times, packing lists and alerts with published, sourced facts.
