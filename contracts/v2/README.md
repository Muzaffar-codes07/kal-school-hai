# Campus plan API · local proposal for #70, #66 and #98

The opt-in Lambda uses the shared store layout and family resolver. A separate v2 transaction adds policy and draft content checks. The v1 deployment, Python exporter and parent app still use the original replay. Nothing here deploys or publishes to the team stack.

See the [winter replay schema](WINTER.md), [integration verdict and response examples](HANDOFF.md) and [AWS approval workflow](AWS.md).

## Try it

The sample family, reviewer, URLs, digest and events here are fictional. On the evening of 7 January, resolve [the family request](request.json) for 8 January. A participant in Class VII needs a science model. Display cards are supplied. Morning buses are cancelled, the return service leaves from another gate and the KG sibling studies online. The [expected reply](response.json) is checked against the API. No child names, section, participation, route, address or microphone data go into the request.

Run `node --test src/api/v2.test.mjs src/api/v2-local.test.mjs src/api/order-check.test.mjs src/api/notice-assistant.test.mjs`. With an isolated, in-memory [DynamoDB Local](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html) already running on localhost, set `KSH_LOCAL_DDB_PORT` to that port to include the SDK integration tests. They create a random table on loopback with synthetic credentials. Stop the temporary emulator to release the table. Keep `AWS_TESTS=0` for local testing.

## Muzaffar · isolated AWS wiring

- Use [`infra/v2-template.json`](../../infra/v2-template.json) for a separate test stack. It creates its own table, the routes and the roles. Then run `infra/init-v2.mjs` to mark the table and create each campus. v2 refuses a table without that marker, including the replay table.
- Mount the six [v1 routes](../v1.md) under `/v2/schools/{schoolId}`. Use an opaque campus ID per school site. Apply API Gateway IAM authorization to all three notice routes. The Lambda also checks the reviewer against that campus. The API has no public registry write path.
- Activate the reviewed [policy](policy.json) through the private policy administrator. The school plan is published separately. The policy retains its own history under `POLICY#<schoolId>`. See [AWS wiring](AWS.md) for required keys and permissions.
- Keep the [general feed](signals.json), [official orders](order.json) and [traffic bulletins](traffic.json) in separate partitions with separate writer permissions. Pin all three to the active policy version. Record `checkedAt` for each office in the order feed, also when it has no orders. The API uses consistent key reads. It logs request ID, school ID and revision for successful plan reads.
- A changed policy requires a new version and a fresh review of pending drafts. Keep policy and school snapshots under the [DynamoDB item limit](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html).
- Do not log request bodies or archive private information. This API accepts public school-wide instructions only. Rider-specific data needs separate access control. No automatic route lookup, contact, speech or notification runs here.

## Shivam · reviewed inputs

1. Check issuer, campus, year, grade, issue and effective dates, exceptions and superseding documents. Register the exact public URL, SHA-256 of the checked source, series, relevant page anchors and the independently reviewed, complete facts. The adapter checks metadata against this trusted record. It does not fetch a PDF, calculate its digest, or verify that a human interpretation is correct.
2. Send the [notice](notice.json), get the versioned preview and publish the exact reviewed IDs with expected revision and idempotency key, as in v1. A missing or altered fact, missing block, changed digest or different policy version fails. A new school, date, grade, exam kind, activity, packing item or text instruction needs no application edit. New decision semantics need validation and tests.
3. Use explicit date windows up to 366 days per clause. Do not invent an end for an open-ended order. Leave it pending until a coverage window is agreed. Use a stable activity and item key for corrections. Withdraw old items explicitly when another document supersedes the event. An event time does not establish regular classes.
4. Preparation values are reviewed plain text. Use CAMPUS or PARTICIPANTS and REQUIRED, REQUESTED, OPTIONAL, PROVIDED or WITHDRAWN. Hours distinguish GATE, REPORT, START and END. Journey changes distinguish TO_SCHOOL and FROM_SCHOOL with a reviewed description and CANCELLED, DETOUR, DELAY, REPLACEMENT or RESTORED. Only public campus-wide instructions belong here.
5. For area advice, validate the issuer and geographical coverage upstream. Send the target school day, area and grade scope. Times are full UTC seconds ending in Z. Supply just the current version per issuer and story ID. A retracted, unavailable, expired or ambiguous record cannot assert a current change. Only an allow-listed AUTHORITY may flag an official campus closure. The school action stays unchanged.

6. For roadblocks, require an official source, a reviewed bulletin reference, named road, direction, verification time and a validity interval overlapping the school day in the policy time zone. The desk verifies the original advisory before storage. The handler filters registered origins and freshness, never verifies external content. Refresh by the earlier of source expiry and fetch time plus the registered maximum age. A future diversion is a scheduled warning.

## Tuhin · parent text

Render one child at a time with an explicit date. Keep the action and cited school evidence separate from advice. Use the returned revision to open the clause's evidence. Do not assume that the campus registry is available offline.

[The local text helper](read.mjs) separates provided materials from tasks and checks participation only on the device. Show a confirmation prompt for unknown participation. For a hybrid day also ask about campus attendance. Keep alerts out of school revision comparisons. On CHECK_BOTH_SOURCES show both sources and suppress travel. Refresh before refreshBy and recheck before leaving. A road diversion for cars cannot change a school-bus stop. Personal navigation requires a separate, informed opt-in and a provider integration.

## Real examples to annotate next

- [Jaipur festival](https://www.ryanedunationschooljaipur.edu.in/public/uploads/circulars/1705487623-65a7ad0733968.pdf) distinguishes requested colours, optional snacks and time slots.
- [Ramjas competition](https://ramjasdayboarding.org/media/uploads/pdf/1762748821_Brochure_Painting_Competition_2025.pdf#page=5) distinguishes school-provided sheets from materials brought by participants.
- [Jaipur annual function](https://www.ryanedunationschooljaipur.edu.in/public/uploads/circulars/1705984860-65af435c42639.pdf) gives costume, change of clothes and food instructions.
- [Sanskriti annual day](https://www.sanskritischool.edu.in/News/annual_day_instructions_2016_DHAROHAR_H.PDF) includes a no-bus rehearsal date and a change of uniform.
- [Sardar Patel Vidyalaya transport](https://spvdelhi.org/page.php?PAGE=50) illustrates why an alternative bus stop needs school confirmation.

These are historical research leads. Recheck original versions and applicability before importing anything.
