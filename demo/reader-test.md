# Phone reader test

Run at Sat 19 December 2026, 12:00 IST. C (Tuhin) runs the test and gives the actual results and wording issues to B (Shivam). This is a blank protocol and log; no readers have been tested in this document.

Use three fresh readers who have not seen the demo or been told the answers. Record them only as Reader 1, Reader 2 and Reader 3. Do not collect names, contact details, children's details, audio or screen recordings of readers.

## Set up

1. Open the updated S20 family plan on a phone: Kabir, Class VIII, and Mira, Class IV, for Wednesday 21 January 2026. Keep the historical replay and fictional-family label visible. Verify that the plan and the original notice link load before inviting a reader.
2. Use the live page: https://main.d2m1475z9zuogj.amplifyapp.com (real service; the API and the signed replay run on build `cefb7f7`; plan revision 2, "Based on notices up to Tue, 20 Jan"). The published plan stays frozen until the recording is done, so nobody publishes or resets. If the test leads to wording fixes, Muzaffar can upload the page on its own (`infra/publish-web.mjs`, which leaves the API and the saved plan alone) before the recording, after telling the group. Open it in a fresh private tab for each reader, so no saved comparison from an earlier visit shows a What changed slip. Record the phone/browser, the displayed revision and the page build below (`cefb7f7`, or the commit of any page-only upload announced in the group). If the live page fails, stop and tell the group before switching: a local-mock session measures the interface only, must be logged as mock, and is not an AWS acceptance check (`web/preview-lan.mjs` serves one on the computer's network address; its first lines say how).
3. Start every reader at the top of the same plan, with Why? closed. Do not demonstrate the page or explain “hybrid.” Read the introduction exactly: “These are fictional children in a replay for 21 January 2026. Please use this page to answer three questions. We are testing the page, not you.”
4. Ask the questions in order. For Q1 and Q2, ask only the first prompt and record the reader's answer before reading the follow-up. Time each prompt separately: start after reading it and stop at the reader's final answer or completed source lookup. Log the first-answer and follow-up durations in seconds and sum them for the total; exclude time spent reading prompts. Preserve the first answer even if the reader changes it after the follow-up. Do not coach or correct answers until all three questions are finished. If help is requested or given, record it explicitly; a refusal or unfinished task is also a result.

## Three questions

| # | First prompt | Follow-up, only after recording the first answer | What the facilitator checks after the test |
|---|---|---|---|
| 1 | “What should each child do on Wednesday 21 January?” | “Does Mira have to go in?” | First answer: Kabir goes in for lessons; Mira has hybrid lessons, and the notice does not say who attends on which day. Follow-up: the school requests parents of junior classes to send their children; this is a request, not a rule. Its small note says the notice does not list the classes, so check that Mira's class is included. Do not count “Mira must stay home” or a definite online day as supported by this notice. |
| 2 | “When is Kabir's unit test?” | “Was it planned for another day before?” | First answer: Thursday 22 January 2026, shown first in the test line. The small note says the notice names Middle and Senior classes and asks the parent to check that Kabir's class is included. Follow-up: the struck original-date note says Wednesday 21 January. Distinguish Wednesday's lessons from Thursday's test date, and record whether the class caution was noticed. |
| 3 | “Find the original notice that supports the new test date. Show me where it says so.” | None | Reader finds Why? beside Kabir's test, opens the original S20 notice dated 20 January, and locates page 1, point 3. Merely reading the app's summary does not complete the source lookup. |

After timing, ask once: “Which words or parts of the page made you stop or hesitate?” Record the answer without suggesting a replacement phrase. Explain any wrong answers only after this debrief.

## Session record

| Field | Actual value |
|---|---|
| Test date and time (IST) | Not run |
| Build commit | Not recorded |
| Phone and browser (no personal identifiers) | Not recorded |
| Real service or local mock; fixture if applicable | Not recorded |
| Displayed school/day/revision | Not recorded |
| Original notice loaded before the test? | Not checked |

Use the same configuration for all three readers. Record a separate session block if it changes.

## Actual answers and timing

Leave entries “Not run” until observed. Do not fill in expected answers as if a reader said them. If a task is stopped, record elapsed seconds and “unfinished”; do not score it as a completion.

| Reader | Question | Actual first answer or source lookup result, before follow-up | First-prompt seconds | Actual follow-up answer | Follow-up seconds | Help requested/given; unfinished tasks |
|---|---|---|---|---|---|---|
| Reader 1 | Q1: each child's action; then Mira's obligation | Not run | — | Not run | — | Not run |
| Reader 1 | Q2: test date; then previous date | Not run | — | Not run | — | Not run |
| Reader 1 | Q3: original notice and paragraph | Not run | — | Not applicable | — | Not run |
| Reader 2 | Q1: each child's action; then Mira's obligation | Not run | — | Not run | — | Not run |
| Reader 2 | Q2: test date; then previous date | Not run | — | Not run | — | Not run |
| Reader 2 | Q3: original notice and paragraph | Not run | — | Not applicable | — | Not run |
| Reader 3 | Q1: each child's action; then Mira's obligation | Not run | — | Not run | — | Not run |
| Reader 3 | Q2: test date; then previous date | Not run | — | Not run | — | Not run |
| Reader 3 | Q3: original notice and paragraph | Not run | — | Not applicable | — | Not run |

| Reader | Q1 seconds, first answer + follow-up | Q2 seconds, first answer + follow-up | Q3 seconds | Total seconds |
|---|---|---|---|---|
| Reader 1 | — | — | — | — |
| Reader 2 | — | — | — | — |
| Reader 3 | — | — | — | — |

| Reader | Exact wording they stumbled on, or “none reported” | Observed hesitation or wrong turn | Answer to the debrief |
|---|---|---|---|
| Reader 1 | Not run | Not run | Not run |
| Reader 2 | Not run | Not run | Not run |
| Reader 3 | Not run | Not run | Not run |

## Review with Shivam

| Reader | Both children's lesson actions and hybrid uncertainty understood unaided? | Mira's request understood as optional? | New and old test dates correct; class caution noticed? | Original supporting paragraph found unaided? |
|---|---|---|---|---|
| Reader 1 | Not run | Not run | Not run | Not run |
| Reader 2 | Not run | Not run | Not run | Not run |
| Reader 3 | Not run | Not run | Not run | Not run |

Send Shivam the completed logs, the build and mode, and any unfinished or assisted tasks. Three readers provide feedback for this screen, not evidence of population-wide usability. Do not invent an acceptance time: report the actual times alongside correctness and assistance.

Prioritise wrong attendance advice, confusion between the lesson and test dates, a request read as compulsory, and failure to find the original source. Record proposed UI or wording changes as a [GitHub issue in this repository](https://github.com/Muzaffar-codes07/kal-school-hai/issues), with the observed result and build; C coordinates changes in `web/` with its current writer. Plan fixes before the Sat 17:00 backup recording. After a material wording change, repeat affected questions with fresh readers and keep the original results separately.

| Issue from the observed results | Proposed change | Owner | Follow-up result/build |
|---|---|---|---|
| Not run | — | — | — |
