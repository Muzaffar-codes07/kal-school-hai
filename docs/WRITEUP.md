# Kal School Hai? Project write-up

Draft for the submission (#21), 18 December 2026. The table under "What has been tested" says what is not
proven yet. Update it, and the line under "How AWS is used", once the live run is done.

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
2. **Check.** Each fact keeps its exact sentence, page and block. The tool reads that sentence again and refuses a
   fact that contradicts it. The PDF's SHA-256 is stored, so a changed file is noticed.
3. **Review.** A person compares the facts with the original. If a notice leaves something open, the person's
   choice is saved with their name and a note, and stays visible as a warning.
4. **Publish.** The review client sends the draft. To publish, it must name every clause that was reviewed, for that
   exact draft version. The API checks the AWS sign-in, the source, the dates, the classes and the list.
5. **Decide.** For each child and topic, the newest notice that applies to that class and day wins. An old notice
   that arrives late can't undo a newer one. If two notices of the same day disagree, the plan says so.
6. **Show.** Both children are answered from the same saved revision, and "What changed" compares it with the last
   plan the parent saw.

Publishing is safe to repeat. If a reply gets lost, the same request returns the same receipt and publishes nothing
new. If two people publish at once, one wins and the other is told to look again.

## How AWS is used

- **Amplify Hosting** serves the parent screen.
- **API Gateway** receives requests. The reviewer routes need an AWS (IAM) sign-in; the family routes don't.
- **Lambda** runs the decision and publishing code on Node.js 22.
- **DynamoDB** keeps the current plan, every earlier revision, the drafts and the receipts. One transaction
  saves a publication completely or not at all.
- **CloudWatch Logs** keeps the request ID and the plan revision for seven days, and no family details.

The stack is one AWS SAM template in Sydney. Today the website, the storage and a status check are deployed. The plan
and publishing routes aren't.

## Who vouches for a fact

Shivam checked seven facts against the original notices: two in the 18 January notice and five in the
20 January notice. These are all the facts the demo uses. The other 17 facts we extracted have not been
reviewed, and they are never sent to the API.

The saved revision records the AWS sign-in that published, the clauses, the draft version and the server's
time. We will publish from Muzaffar's sign-in, so Muzaffar is recorded there as the publisher. The name of the
person who checked the facts is in the review records in `examples/`. These records show who vouched for a fact. They
can't prove that someone read the PDF.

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
  The December notice isn't part of the demo, and no person has reviewed its facts yet.
- **No OCR.** A scanned PDF is refused. We haven't measured extraction on other notices, so we claim no accuracy.
- **No notifications.** A parent has to open the page, and no personal accounts exist.
- **Unknown stays unknown.** The notices give no pickup time, no end date for hybrid lessons, and no detail on who
  attends on which hybrid day.

## What has been tested

| Claim | Evidence so far | Still open |
|---|---|---|
| The facts match the notices | A person checked the seven facts. All three PDFs were downloaded again on 18 December; the two January files are identical to the ones reviewed | 17 facts that aren't shown |
| Source links open the right notice | All three links opened, and every cited page and paragraph compared with the PDF text, with Claude Code, 18 December | Opening them from the live page, together with Tuhin |
| Review, publish and retry work | The real client, the real API code and DynamoDB Local on one computer, with a simulated sign-in | A real publication on AWS |
| A late old notice changes nothing | Automated tests with both orders | The same run on AWS |
| Competing and repeated publications are safe | Automated tests; Muzaffar also ran the storage tests on real DynamoDB | The same through the live API |
| Parents understand the page | Nothing yet | Reader test with three people, Saturday 19 December |
| It runs on AWS from end to end | Website, storage, status check and sign-in only | Deployment of the plan and publishing routes, then the live check |
