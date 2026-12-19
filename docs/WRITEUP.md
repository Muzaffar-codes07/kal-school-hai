# Kal School Hai? Project write-up

For the submission (#21, #22), updated on 19 December 2026. The table under "What has been
tested" keeps local tests and live AWS runs apart, and says what is still open.

## The problem

In winter, Delhi's bad air changes school plans overnight. On 18 January 2026, Sanskriti School wrote that
Nursery to IX and XI would have hybrid lessons from the next day. Two days later, a second notice brought
VI to IX and XI back to campus, kept Nursery to V hybrid, and moved some unit tests to 22 January.

A parent with two children has to work out which notice counts, for which child, and for which day. It gets
harder when an old notice is forwarded again after the new one.

## What we built

Kal School Hai? ("Is there school tomorrow?") turns the notices into one plan per child. Our demo replays
21 January 2026 with two fictional children:

- **Kabir, Class VIII:** goes in. The unit test moved from 21 to 22 January.
- **Mira, Class IV:** stays hybrid. The school *requests* that juniors come in, and the page says it is a request.

Every line has a "Why?" that names the notice, the page and the paragraph, and links to the original PDF.
Where the notice is silent, the page says so. No pickup time is printed, so none is shown.

## How it works

1. **Read.** A command splits the PDF into numbered blocks, and fixed rules turn known sentences into facts. No AI
   model is used. A sentence the rules don't know is listed and stops publication.
2. **Check.** Each fact is a small record: topic, value, classes, dates, and the exact sentence, page and block it
   came from. The tool reads that sentence again and refuses a fact that contradicts it. The PDF's SHA-256 is
   stored, so a changed file is noticed.
3. **Review.** A person compares the facts with the original and can confirm, correct or flag each one. If a notice
   leaves something open, the person's choice is saved with their name and a note, and stays visible as a warning.
4. **Publish.** The review client sends the draft, and the API gives it a version number. To publish, the client must
   name every clause that was reviewed, for that exact version. The API checks the AWS sign-in, the source, the
   dates, the classes and the list. A missing, extra or repeated clause, or an older version, is refused. So a wrong
   field can be corrected before publishing: the corrected draft gets a new version, and the wrong one can't be
   published any more.
5. **Decide.** Notices of the same school and series are compared by issue date. For each class, topic and original test
   date, the latest one that applies wins. The order in which they arrive doesn't matter, so an old notice
   forwarded late can't undo a newer one. If two equally recent notices give different test dates, the plan
   shows both sources and no date.
6. **Show.** Both children are answered from the same saved revision, and "What changed" compares it with the last
   plan the parent saw.

Publishing is safe to repeat. If a reply gets lost, the same request returns the same receipt and publishes nothing
new. If two people publish at once, one wins and the other is told to look again. When something fails, the review
client shows only a known error code and the next step. From a successful reply it shows only the agreed fields, and
only with values it knows. A reply without them counts as an error, not a success.

## How AWS is used

- **Amplify Hosting** serves the parent screen.
- **API Gateway** receives requests. The reviewer routes need an AWS (IAM) sign-in; the family routes don't.
- **Lambda** runs the decision and publishing code on Node.js 22.
- **DynamoDB** keeps the current plan, every earlier revision, the drafts and the receipts. One transaction
  saves a publication completely or not at all.
- **CloudWatch Logs** keeps the request ID and the plan revision for seven days, and no family details.

The stack is one AWS SAM template in Sydney. All of it has been live since 18 December 2026, and the hosted page reads
its plans from it. Muzaffar published the 18 January notice there first, and the 20 January notice at 22:17 IST, with
Shivam's review client.

## AI tools we used

| Tool | Who |
|---|---|
| Claude Code | Muzaffar, Shivam, Tuhin |
| Codex | Shivam, Tuhin, Vedanshu |

They helped us build the project. The product itself uses no AI model: fixed rules read the notices, and a person checks
the facts. [CREDITS.md](CREDITS.md) has the details.

**PENDING CONFIRMATION:** whether the video uses AI for its voice, music or images (Tuhin), and any other tool (Muzaffar).

## Who vouches for a fact

Shivam checked seven facts against the original notices: two in the 18 January notice and five in the
20 January notice. These are all the facts the demo uses. The other 17 facts we extracted have not been
reviewed, and they are never sent to the API.

The saved revision records the AWS sign-in that published, the clauses, the draft version and the server's
time. Both notices were published from Muzaffar's sign-in, so Muzaffar is recorded there as the publisher, not
Shivam. The name of the person who checked the facts is in the review records in `examples/`. These records show
who vouched for a fact. They can't prove that someone read the PDF.

## Limits

- **Which classes: our reading in four places.** Class applicability is based on the team's interpretation of the
  sample data, not explicitly stated in the original school circular.

  | Fact | What the school wrote | Our reading |
  |---|---|---|
  | Tests wait until classes are offline again (18 January) | No classes named | Class VIII |
  | Request to send children | "junior classes" | Classes I to V |
  | Buses run at regular timings | No classes named | Classes I to IX and XI |
  | Tests move to 22 January | "Middle and Senior classes" | Class VIII |

- **A replay, not a live service.** It covers 19 to 22 January 2026 and, separately, 15 December 2025, with fictional
  children. 22 January is the last day of our replay, not a date on which the school's rules end.
- **Three notices from one school.** The API accepts only these. The rules know the wording of the two January notices.
  The December notice isn't part of the demo. No person has reviewed its facts, so we make no claim about them.
- **No OCR.** A scanned PDF is refused. We haven't measured extraction on other notices, so we claim no accuracy.
- **Missing classes can slip through.** Where a notice names no class, neither the review tool nor the API can notice
  that one was left out. The tool shows a warning, and the reviewer has to check.
- **Shivam has not checked AWS independently.** Muzaffar ran the checks on AWS, and Vedanshu and Tuhin confirmed those
  named below.
- **The newest review client has only read from AWS.** Both notices were published with the version before it. On
  19 December Muzaffar ran the newest one against the live API: `status` for both notices, a missing draft, a wrong
  address and a refused sign-in. It has not submitted or published there.
- **No notifications.** A parent has to open the page, and no personal accounts exist.
- **Unknown stays unknown.** The notices give no pickup time, no end date for hybrid lessons, and no detail on who
  attends on which hybrid day.

## What has been tested

**On one computer** means automated tests or a local run with a simulated sign-in. **On AWS** means the deployed
service. Muzaffar ran those checks. Vedanshu separately confirmed both publication orders, the sources and the plan on
the live page. For the competing publications, Vedanshu signed off Muzaffar's posted results and didn't run them again.
The checks are recorded in
[#14](https://github.com/Muzaffar-codes07/kal-school-hai/issues/14),
[#21](https://github.com/Muzaffar-codes07/kal-school-hai/issues/21),
[#31](https://github.com/Muzaffar-codes07/kal-school-hai/issues/31),
[#32](https://github.com/Muzaffar-codes07/kal-school-hai/issues/32) and
[#33](https://github.com/Muzaffar-codes07/kal-school-hai/issues/33).

| Claim | On one computer | On AWS, 18 and 19 December 2026 | Still open |
|---|---|---|---|
| The seven facts match the notices | Shivam checked them against the PDFs. The school's public files were still identical to the reviewed ones on 18 December | The plans and sources match the agreed examples | The other 17 facts, which aren't shown |
| Source links open the right notice | Both January links open the reviewed files. Each cited page and paragraph holds the quoted sentence. On a local copy of the page, every "Why?" names the right notice | All seven sources are served with the right revision. Vedanshu saw all six "Why?" panels on the live page name the 20 January notice, and Tuhin [opened each link](https://github.com/Muzaffar-codes07/kal-school-hai/issues/21#issuecomment-7849954665): all six lead to that notice's PDF | |
| The service is deployed | | Page, API and storage are live at commit cefb7f7. Deployed by Muzaffar. Vedanshu saw the final plan on the live page | |
| Review and publish work | The real client against the real API code | Muzaffar published 18 January as revision 1 and 20 January as revision 2, with the signed review client. Vedanshu confirmed it | The newest client hasn't submitted or published on AWS |
| A wrong field can be corrected before publishing | A bus fact without Classes I to V was sent, corrected and sent again. Only the corrected version could be published | Not tried on the live site, on purpose ([#19](https://github.com/Muzaffar-codes07/kal-school-hai/issues/19)) | |
| A late old notice changes nothing | Both orders | 18 then 20 January on the live site, and 20 then 18 January on a separate stack, end with the same plan. Vedanshu confirmed both | |
| Callers without permission can't publish | Missing and unlisted sign-ins are refused | Callers who aren't signed in get 403 | |
| Repeated and competing publications are safe | Retries add no revision. Of two writers at the same moment, one wins | Both notices targeted revision 0. One was accepted and one refused, and repeating them added nothing. Muzaffar ran this on a separate stack with the same API code, not on the parents' site. The AWS logs show that the two requests did not overlap. [Signed off by Vedanshu](https://github.com/Muzaffar-codes07/kal-school-hai/issues/32#issuecomment-7860132226) | |
| A request can be followed through AWS | | The request ID on the page matches the Lambda log, and its revision matches DynamoDB. [Approved by Vedanshu](https://github.com/Muzaffar-codes07/kal-school-hai/issues/33#issuecomment-7860138499) | |
| Parents understand the page | | | Tuhin's reader test with three people ([#26](https://github.com/Muzaffar-codes07/kal-school-hai/issues/26)) |
