# Backend integration handoff · Kal School Hai?

**Ready for local integration on v2. Hold live claims.** The fixtures are fictional. The reference uses one family revision, separate public updates and private choices on the device. It makes no live requests. No infrastructure or production web changes are included.

| Issue | What can be integrated now | What remains open |
|---|---|---|
| [#70 · Tonight’s Preparation](https://github.com/Muzaffar-codes07/kal-school-hai/issues/70) | School packing instructions by campus, grade, date, activity and item. The parent confirms participation on-device. Required and optional items can be checked. School-provided items never count toward readiness. Requests remain requests. | Shivam reviews real instructions, including the 20 Jan circular. Tuhin wires the presenter, persists optional dismissals through the school day and checks refresh behavior. Area suggestions still need official reasons, sources and expiry via #68. No inferred health thresholds. |
| [#66 · Travel](https://github.com/Muzaffar-codes07/kal-school-hai/issues/66) | Two independent school legs. A morning cancellation leaves the return, lessons and exams intact. The road message is an area advisory for one direction. | Tuhin keeps travel mode local. Shivam and Muzaffar verify the source and protect its writer. Pilot two authorised routes and check one actual Delhi diversion before claiming route coverage. Private stops, GPS, custom maps and ETAs remain out of scope for this adapter. |
| [#98 · One answer](https://github.com/Muzaffar-codes07/kal-school-hai/issues/98) | Keep the published school action. An official contradiction gets a prominent check-both-sources warning and hides travel. Conflicting authorities, old, missing, failed and retracted feeds have local tests. | Tuhin mirrors this on page and widget. Muzaffar wires feeds, consent and push. Test settings and quiet hours end to end. A school change or official conflict must remain visible. |

## Try the same family three ways

Use `POST /v2/schools/sample-campus/plans/resolve` with [request.json](request.json). The school day is 8 January 2027. The sample clock is 7 January at 19:35 IST. The two children share revision 1. Class VII has campus lessons. KG studies online with empty preparation and journey lists.

1. [Road advisory response](response.json) uses [traffic.json](traffic.json) and [signals.json](signals.json). A participant packs a model and gets display cards at school. The uniform applies to everyone in the covered grades. An extra snack is optional. A morning bridge diversion has a separate source. It does not establish bus access.
2. [Conflict response](response-conflict.json) uses [order.json](order.json) in the official order partition. The school still says GO_FOR_CLASS. Put the order and school evidence together above any next step. Hide travel. Phrase preparation conditionally.
3. [Unavailable response](response-unavailable.json) has neither usable source. An order feed that was checked and is empty is different: `district` is then not in `unavailable`. Name the unavailable providers. Never say the road is clear. The school’s own bus instructions still apply.

`CHECK_BOTH_SOURCES` can come with an empty `items` list. Then a newer order has ended or can't be read, and `authorityAction` is CHECK_SCHOOL. Show the same warning and hide travel.

Excerpts from the first child in each HTTP 200 response follow. The links above give complete wire bodies.

**School instructions**

```json
{
  "action": "GO_FOR_CLASS",
  "preparation": [
    {
      "activity": "Science exhibition",
      "item": "model",
      "obligation": "REQUIRED",
      "audience": "PARTICIPANTS",
      "state": "KNOWN",
      "value": "Science model",
      "evidence": [
        "event-day-model"
      ]
    }
  ],
  "journey": [
    {
      "direction": "FROM_SCHOOL",
      "service": "DETOUR",
      "state": "KNOWN",
      "value": "Return bus leaves from the east gate",
      "evidence": [
        "event-day-out"
      ]
    },
    {
      "direction": "TO_SCHOOL",
      "service": "CANCELLED",
      "state": "KNOWN",
      "value": "No morning bus",
      "evidence": [
        "event-day-in"
      ]
    }
  ]
}
```

**Conflicting district order**

```json
{
  "action": "GO_FOR_CLASS",
  "advice": {
    "status": "CHECK_BOTH_SOURCES",
    "showTravel": false
  }
}
```

**No usable updates**

```json
{
  "advice": {
    "status": "UNKNOWN",
    "showTravel": true,
    "items": [],
    "unavailable": [
      "district",
      "roads"
    ]
  }
}
```

Open `GET /v2/schools/sample-campus/revisions/1/evidence/event-day-model` for the model's page and source. A request for an uncovered day returns HTTP 422 `{"error":"UNSUPPORTED_DAY"}`. Never reuse yesterday’s checklist.

## Integration order

1. **Vedanshu + Shivam** agree on [policy](policy.json), [notice](notice.json), stable event and item keys, dates, grade scope, cancellations and page anchors. Verify original documents externally and record corrections or withdrawals. The backend checks the registry binding. It cannot authenticate a PDF or a traffic bulletin by reading a timestamp.
2. **Tuhin** can start immediately on the three fixtures. Call [tonight and nightBefore](read.mjs) with private participation and attendance, current time and direction. Ask when participation is unknown. Hide campus items for remote days. Keep checks keyed by school, child, date, revision and item. Optional dismissals expire at the school-day boundary. Never dismiss a conflict. Replace the samples together when switching to the API.
3. **Muzaffar** follows [the isolated stack instructions](README.md). Restrict the traffic partition to the trusted verification workflow before enabling #68. Verify the [atomic policy check](AWS.md) by changing policy during a staged publication. Expect HTTP 409 STALE_POLICY and no partial writes. Validate IAM with real role identities and test that the general feed cannot write traffic or school records. Keep the replay untouched.
4. **Vedanshu + team** rerun the original 14 checks plus both legs, membership, correction, withdrawal, stale warnings, conflicting authorities, offline refresh, local choices and a real route trial. Correlate Lambda request ID with the returned revision and DynamoDB record. Verify logs exclude payloads. Only then advance the relevant checklist items.

## Open decisions

- **Orders aren't in the school history.** A family can open the evidence for a school clause in an old revision. An order shown beside it is gone once the feed changes. Keeping a copy needs a decision on storage and retention (Vedanshu, Muzaffar).
- **One web address per office.** Delhi publishes on both `edudel.nic.in` and `www.edudel.nic.in`. An order on an unregistered address is reported as a failed check, not used (Vedanshu, Shivam).

## Routing and voice after the text path works

Start with the [official Delhi advisory channel](https://trafficupdates.delhipolice.gov.in/). Confirm reuse terms and a reliable intake method. A reviewer records issuer, bulletin reference, road, direction, applicable local date, time window, source and verification time. A social report or a guessed train timetable cannot close a road or cancel a bus.

For opt-in driving directions, use [Amazon Location CalculateRoutes](https://docs.aws.amazon.com/location/latest/APIReference/API_CalculateRoutes.html) with the intended departure, alternatives and verified avoidance geometry when available. Check the proposed route intersects the affected segment and time window before warning a specific parent. Suppress unverified detours. Recalculate for the return trip and refresh before departure. Use a parent-selected public starting point when possible. Keep location out of school requests, analytics and logs.

Read the visible answer, date, uncertainty and required items first. Prefer local speech. For optional cloud narration, [Polly](https://docs.aws.amazon.com/polly/latest/dg/available-voices.html) supports Hindi and Indian English. Render only generic approved phrases. For optional [Transcribe](https://docs.aws.amazon.com/transcribe/latest/dg/supported-languages.html) use push-to-talk and editable confirmation in hi-IN or en-IN. Confirm child, day and action locally. Never publish, send leave or change attendance from a transcript. Configure [service improvement opt-out](https://docs.aws.amazon.com/transcribe/latest/dg/opt-out.html) before a pilot. Keep voice and location consent independent.
