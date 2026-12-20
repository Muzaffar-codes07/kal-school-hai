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
| Other calendar facts | Single-day event values SESSION_START and ROUTINE_PENDING use CAMPUS. Events do not establish lessons. A reopening with independent lesson evidence applies only on its supported dates. |
| Undated calendar | Use explicit null issued on the registry document, notice and each fact. Only single-day facts qualify. An undated fact cannot supersede a dated fact. |
| Recurring hours | Add document academicPeriod with reviewed from and through dates. Each fact must fit inside it. Use weekdays [1,2,3,4,5] for Mon–Fri, [6] for Sat. No default Sunday or later-year carryover. Do not derive the academic year from the requested date. |
| Arrival | Send hours with slot REPORT, value 08:25, force REQUEST and audience FAMILY_DROP_OFF. Separately send GATE, 08:30, STATED, CAMPUS. Use RULE only for mandates. FAMILY_PICK_UP and CAMPUS can both have an END time. Match by slot and audience. |
| Uniform | A cited CAMPUS preparation on an unresolved day appears under conditionalPreparation with condition IF_ATTENDING_CAMPUS. It never creates a checklist task or a journey. Confirmed online and holiday days suppress campus preparation. |

Run `node --test --test-isolation=none src/api/v2.test.mjs`. In #102 keep an independent expected matrix for actions, withheld answers, forbidden facts and exact error codes. Compare the entire original retry receipt and the full approved head before and after rejected imports. Record any unrepresented source clauses separately. Passing an adapter simulation does not establish source approval or live AWS behavior.
