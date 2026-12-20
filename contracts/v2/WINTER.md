# Winter replay contract for #102

This proposal belongs to #100. Run it against a separate seeded v2 store. Keep originals private and human review pending until a person checks the wording, audience, dates and exceptions.

## District coverage without a school notice

Use the existing [resolve request](request.json) with grades 7 and 8. Leave the school at revision 0. For this fictional example use policy version `winter-b`, area `sample-zone`, institutionType `PRIVATE` and district provider effects `["VACATION","REMEDIAL_CONTINUES"]`. Supply [district.json](district.json) through the isolated ORDER# reader at 2027-01-07T14:05:00Z.

Selected response fields for the two siblings follow.

```json
{
  "revision": 0, "asOf": null,
  "children": [
    {"ref":"p1","action":"CHECK_SCHOOL","advice":{"authorityAction":"NO_CLASS","showTravel":false}},
    {"ref":"p2","action":"CHECK_SCHOOL","advice":{"authorityAction":"CHECK_TIMETABLE","showTravel":false}}
  ]
}
```

Read official citations from advice.items. The school action, revision, asOf and evidence belong to the school only. Never infer a campus trip from an order. With no active school clause, at least one requested grade must match a fresh scoped order or the API returns 422 UNSUPPORTED_DAY. An unmatched sibling gets no authorityAction. News, weather, traffic and legacy singular effect flags cannot establish day coverage.

- Register area and institutionType on the campus policy. Scope each order to area, institutionTypes, grades, optional excludedGrades and an inclusive local from/through window. Use distinct IDs for distinct grade rules. Keep day, policy version, issuer, HTTPS origin, freshness and retraction checks. A new scope needs a new policy version.
- Send an allow-listed effects array. VACATION yields NO_CLASS. REMEDIAL_CONTINUES yields CHECK_TIMETABLE. STOP_IN_PERSON alone yields CHECK_SCHOOL. Paired with REQUIRE_ONLINE it yields ONLINE. REQUIRE_HYBRID yields HYBRID and accepts qualifier ONLINE_WHERE_FEASIBLE. IN_PERSON describes the mode only.
- A school disagreement sets advice.status to CHECK_BOTH_SOURCES and hides travel. Display both sources. Incompatible orders also set authorityAction to CHECK_BOTH_SOURCES. Never translate stopped physical lessons to a holiday.
- For Kargil, bind the fixture to a verified covered institution type. Exclude X and XII from vacation and give them a separate remedial instruction. Check a different district and the day after expiry with the same feed present.

## Document and device scope

Each example below is a fragment of a reviewed fact. Keep the common fields and matching evidence block in [the registry](policy.json) and [notice](notice.json).

| Case | Fields and interpretation |
| --- | --- |
| Boarders | `topic=event, value=HOSTEL_RETURN, audience=BOARDERS` on the exact return day. Pass boarding to [nightBefore](read.mjs) locally. BOARDER sees the event, DAY skips it, unknown asks. Never send boarding to the API. |
| Other calendar facts | SESSION_START is a single day. ROUTINE_PENDING spans only the reviewed interval. Both use CAMPUS. Events do not establish lessons. A reopening with independent lesson evidence applies only on its supported dates. |
| Undated calendar | Use explicit null issued on the registry document, notice and each fact. Only single-day facts qualify. An undated fact cannot supersede a dated fact. |
| Recurring hours | Add document academicPeriod with reviewed from and through dates. Each fact must fit inside it. Use weekdays [1,2,3,4,5] for Mon–Fri, [6] for Sat. No default Sunday or later-year carryover. Do not derive the academic year from the requested date. |
| Arrival | Send hours with slot REPORT, value 08:25, force REQUEST and audience FAMILY_DROP_OFF. Separately send GATE, 08:30, STATED, CAMPUS. Use RULE only for mandates. FAMILY_PICK_UP and CAMPUS can both have an END time. Match by slot and audience. |
| Uniform | A cited CAMPUS preparation on an unresolved day appears under conditionalPreparation with condition IF_ATTENDING_CAMPUS. It never creates a checklist task or a journey. Confirmed online and holiday days suppress campus preparation. |
| Revised bus hours (RJ1-07) | Use `topic=transport`, `value=FOLLOWS_NEW_HOURS` for the general timetable notice. Cite the school and keep stop times unknown. Do not manufacture two journey legs or a delay. Review the academic period and weekdays independently. |
| Break exception (LDK1-02) | Allow-list `BREAK_EXEMPT` and send a separate scoped order with the original link and source type. Alone it gives CHECK_SCHOOL. With REMEDIAL_CONTINUES it preserves CHECK_TIMETABLE. A simultaneous applicable VACATION requires checking both sources. Never infer attendance from an exception. |

### Sanskriti preparation review

[S20-F07 through F10](s20-preparation.json) are a proposed mapping of [the January 20 notice](https://sanskritischool.edu.in/News2026/Jan/JAN%2020_School%20_Offline%20Class%20Advisory.pdf) to the [source record](../../examples/S20.json). The PDF supports all four instructions. The numeric grade set and January 21–22 window limit this test to the existing replay. The packing paragraphs do not specify those boundaries.

The file has no reviewer or activation permissions. Confirm the original, scope and obligations before including the four clauses alongside the existing S20 clauses in a new policy version. Replacing the document with just the four items would drop its school decisions. The in-memory test checks the citations, unchanged attendance and the private campus choice for a hybrid child. The hosted v1 contract remains unchanged.

Use the same child and revision across the answer, reasons, reminders and trip. For CHECK_BOTH_SOURCES, show the school citation and available order links together. Suppress actionable travel and preparation even when a reminder was previously saved. If an office is unavailable, label it unchecked. Never substitute demonstration feeds for a missing source.

Run `node --test --test-isolation=none src/api/v2.test.mjs`. In #102 keep an independent expected matrix for actions, withheld answers, forbidden facts and exact error codes. Compare the entire original retry receipt and the full approved head before and after rejected imports. Record any unrepresented source clauses separately. Passing an adapter simulation does not establish source approval or live AWS behavior.

## Applying corrections safely

- On each requested day, resolve lessons separately for each grade. Later cited ONLINE or HOLIDAY instructions invalidate earlier hours from the same school and series. Keep hours published with the corrected timetable. Preserve prior revisions and their citations.
- A later cited lesson in the same series also ends an earlier ROUTINE_PENDING message for the grades and days it covers. Use a reviewed upper bound for pending routines. A review cutoff is an internal evidence limit. Never describe it as the date classes resume.
- For a scoped authority record send exactly one of a printed through date or `"openEnded": true`. Preserve the real issue time, fetch time and expiry. Revalidate on every read. An expired item may still exist in [DynamoDB after TTL expiry](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html).
- Set sourceType to PRESS_RELEASE or SIGNED_ORDER only when verified. Omission means unclassified. Show the original link and source type. Never promote a press release to a signed order.
- Use a stable issuer across circulars. The optional supersedes array names prior record IDs. Only an explicitly linked, strictly later record from the same issuer can replace an applicable order. A signed order requires a signed replacement. A press release can replace only an earlier press release. An unclassified record never establishes a signature. The API filters both records for grade, area, institution, day and freshness first. Preserve independent disagreements. Keep the reviewed replacement link in the feed even after withdrawal or expiry. It prevents the previous order from reappearing as current advice. If both records are removed, preserve that retirement upstream on future refreshes. The API cannot infer a missing link from a prior feed snapshot. A withdrawn or expired replacement leaves authorityAction at CHECK_SCHOOL and hides travel while the replacement remains unresolved. The same holds for a replacement whose own last day has passed, one that appears in two versions, and an active one we can't use. If the school published a plan for that day, its action stays as published and advice.status is CHECK_BOTH_SOURCES, so no screen presents the plan as settled.
- Each office has one of two states for a child and day. **Checked**: the envelope matches, `checkedAt` for that office is within its `maxAgeSeconds`, and every order about this child can be used. **Not checked**: anything else, such as a failed, missing, mismatched or stale feed, an expired order, two versions of one order, or an active order we can't use (an unregistered web address, an unknown effect or source type, no institution types, no end and no openEnded).
- Not checked and no school coverage: HTTP 422 with `{"error":"UNSUPPORTED_DAY","orderCheck":"UNAVAILABLE"}`. Ask the parent to retry or check with the school. Not checked with school coverage: keep the school answer and name the office in `advice.unavailable`.
- Checked and nothing applies: the plain `{"error":"UNSUPPORTED_DAY"}`, or a school answer that doesn't name the office as unavailable. A withdrawn order and an order plainly about another district, kind of school, class or date count as nothing, not as a failure. `unavailable` for news, weather and roads keeps its meaning: no usable item.

If a school holiday or disputed lesson plan overlaps HOSTEL_RETURN or SESSION_START, the event has state CHECK_SCHOOL, both sets of evidence and no confirmed day. Ask the family to confirm before travel. Day pupils still skip hostel messages. A holiday alone does not establish a new return date.

A fictional replacement in the same trusted district feed would carry these fields alongside the existing identifiers, scope and timestamps.

```json
{
  "from": "2027-01-08",
  "openEnded": true,
  "sourceType": "SIGNED_ORDER",
  "supersedes": ["prior-physical-rule", "prior-online-rule"],
  "effects": ["REQUIRE_HYBRID"],
  "qualifier": "ONLINE_WHERE_FEASIBLE"
}
```

Run the backend regression cases with `node --test --test-isolation=none src/api/v2.test.mjs src/api/order-check.test.mjs src/domain/open-orders.test.mjs`. Re-run the independent winter adapter against this commit after updating its pin. Use openEnded only for verified open-ended orders, remove synthetic through dates from those test records and expect PRESS_RELEASE on the relevant citations. Keep review limits and actual source dates separate.
