# Demo script: 2 minutes 40 seconds

Recording plan for C (Tuhin), with one narrator. This is a script, not a record of completed checks. The AWS stack and hosting are not deployed at the time of writing. Local mock footage is rehearsal material only; it cannot prove publication, notice ordering or AWS execution.

Keep this label visible throughout the parent flow: **Historical replay · 21 January 2026 · fictional children**. Introduce Kabir as Class VIII and Mira as Class IV. All times below are positions in the final video.

| Time | What's on screen | Narration |
|---|---|---|
| 0:00–0:15 | Title, replay label, and the issue dates of the two school notices: 18 and 20 January 2026. | “A school notice changes tomorrow's plan. Then an older notice gets forwarded again. Which child goes in, and when is the test? Kal School Hai? puts the answer and its source together.” |
| 0:15–0:35 | Phone: the S18-only plan for Wednesday 21 January. Show both fictional children, Kabir's postponed test with no new date, and the unknown bus information. | “This is a historical replay for 21 January 2026, with fictional siblings Kabir in Class Eight and Mira in Class Four. With only the 18 January notice, both have hybrid lessons. Kabir's unit test is postponed, but no new date is announced.” |
| 0:35–0:55 | Real service: publish the reviewed S20 draft through the team's protected review path. Refresh the phone. Cut between the old test line and the updated line. Do not expose the review credential. | “A reviewer checks the newer notice before publishing it. Refreshing the family plan now shows the correction. The service uses the notice's issue and effective dates for each topic, rather than the order in which documents arrive.” |
| 0:55–1:20 | Phone, updated plan: Kabir “Goes in”; unit test moved from Wed 21 to Thu 22 January. Scroll to Mira “Hybrid day” and the school request. | “Kabir goes in for lessons on Wednesday. His unit test moves from Wednesday the twenty-first to Thursday the twenty-second. Mira's lessons stay hybrid, online where available. The school would like younger pupils on campus: a request, not a rule. Buses run as usual; this notice gives no exact pickup time.” |
| 1:20–1:40 | Tap Why? beside Kabir's test. Show the revision's S20-exam source, then open the original notice: page 1, point 3. Keep the replay label in the edit when leaving the app. | “Tap Why beside the test to check the new date. The source identifies the 20 January notice, page one, point three. Open the original to check the supporting paragraph. Our short summary is a paraphrase; the notice is what counts.” |
| 1:40–2:05 | Real service, separate clean run: show S20 published first, then the previously unseen S18. Resolve the same family again and compare the final actions, test date, bus uncertainty and evidence IDs with the first run. | “Now reverse the order in a separate clean replay. Publish the newer notice first, then the previously unseen older notice. Kabir still goes in, his test is still Thursday, and Mira remains hybrid. The final advice and supporting sources match the first run. An older forward has not undone the correction.” |
| 2:05–2:30 | Muzaffar's AWS proof clip: phone response, a matching sanitised Lambda request identifier, and the DynamoDB revision returned for that response. Use a readable split screen and matching highlights. | “This final request runs against the real AWS service. The phone response is matched to this sanitised Lambda request identifier and the DynamoDB revision. That ties what the parent saw to the executed request and stored plan. The local fixture server is only for rehearsing the screen.” |
| 2:30–2:40 | End card: repository link, replay label, and limitations: reviewed historical notices; fictional family; no live extraction demonstrated. | “Two children, clear actions, with evidence behind the change. Reviewed historical notices and fictional children. Live PDF extraction is not demonstrated.” |

## Shot list and dependencies

| Shot | Capture | Real AWS stack or local mock? |
|---|---|---|
| 1. Opening | Title, issue dates, replay label. | No service needed. Use approved source material; do not add original PDFs to the repository. |
| 2. S18-only phone plan | Both hybrid; test date pending; bus unknown. | Mock `before` is enough to rehearse framing. Record the final flow against the real service after publishing S18 into a clean test state. |
| 3. Reviewed correction | Protected S20 publication, refresh, updated family plan. | Real service and AWS storage required. A mock restart does not demonstrate a review or publication. B supplies reviewed inputs; A and D provide the working publication path. |
| 4. Parent decisions | Kabir's lesson action and changed test date; Mira's hybrid status and request wording; bus uncertainty. | Mock `after` is enough for rehearsal. Use the real service in the final parent flow. |
| 5. Why? and original | S20-exam for the displayed revision; page 1, point 3 of the school notice. | Mock `after` can rehearse the sheet; the original link needs connectivity. Final footage must retrieve evidence from the real displayed revision. |
| 6. Older notice last | A second isolated run, S20 then previously unseen S18, compared with S18 then S20. | Real decision service and AWS storage required. The mock's `late` response is canned and cannot prove this. |
| 7. AWS proof | Phone response matched to Lambda execution and DynamoDB revision. | Real AWS stack required. Muzaffar records this clip at Sat 19 Dec, 17:00 IST. |
| 8. End card | Public repository link and demonstrated limitations. | No service needed. Verify the final link before export. |

## Capture and edit notes

- Use the same fictional family request for both notice orders. A and D prepare two isolated clean runs; C does not reset a shared environment. In the second run, S18 must be previously unseen, rather than a duplicate retry. Save the final semantic comparison. Revision numbers may differ between runs: compare the advice and evidence, not equality of revision numbers.
- For the AWS clip, D supplies the actual correlation method supported by the deployed service. Show the response's revision, its matching Lambda execution and that revision in DynamoDB; a stack overview alone is insufficient. Use the same sanitised request identifier wherever it appears so the match remains visible. Keep only the minimal fields needed for this proof.
- Keep credentials, signed URLs, `.env` files, raw uploads and real children's details out of every recording. Close unrelated tabs and account panels before capture. Keep sanitisation from hiding the fields needed to verify the match.
- Do not narrate the planned AWS, publication or ordering shots as successful until their recordings support the claim. If AWS is unavailable, use the work board's labelled local AWS implementation fallback and rewrite the AWS segment to name what actually ran. Never substitute the fixture server as proof.
- Do not claim live extraction or Bedrock use unless B ships it and the recording proves it. If the implemented ordering rule differs from the script's sentence, A must correct the narration before recording.
- Capture one full backup take at Sat 19 Dec, 17:00 IST. Vedanshu checks unsupported claims at Sun 20 Dec, 12:00 IST. C finishes the public or unlisted YouTube cut by Sun 16:00 IST and gives the link to Vedanshu.
- Aim for 2:40 including title, transitions and end card; the uploaded video must be strictly shorter than 3:00. Read the narration aloud, trim pauses as needed, and measure the exported file. Check narration, dates and proof text on a phone. Do not speed up the evidence until it becomes unreadable.
