# Acceptance and AWS recording guide

## Local run

Use a clean, full checkout, Node 22, Java, [DynamoDB Local](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html) and Gitleaks 8. Run from the repository root on a private development machine.

```sh
npm ci
npm test
DYNAMODB_LOCAL_HOME=/path/to/extracted-dynamodb node contracts/acceptance/local.mjs
```

The second suite runs the API and store tests against a new in-memory emulator. Each test gets its own key prefix. The runner uses a loopback endpoint, synthetic credentials and fictional families. It stops only the emulator it started. No scan, shared reset, cloud credentials or live write is required. A failed test, missing scanner, shallow checkout or dirty tree fails the run. Keep the final commit ID, count and result.

| # | Evidence required | Local check |
|---|---|---|
| 1 | S18 alone | Both actions match the hybrid fixture |
| 2 | S18 then S20 | Both plans, moved test and evidence match the after fixture |
| 3 | S20 then unseen S18 | Independent stores, identical final plan digest, opposite revision histories |
| 4 | One revision per family | Publish mid-read, count one head read, then verify both siblings |
| 5 | Historical sources | Retrieve revision 1 after revision 2 and reject a future source at revision 1 |
| 6 | Transport changes only | Suspend the bus and retain lessons and exam |
| 7 | Contradictory exam dates | CONFLICT, both citations, no chosen date |
| 8 | Idempotency | Drop the first client reply, inject transaction timeouts and verify the original receipt and review |
| 9 | Reused key | Change the revision or reviewed list and expect KEY_REUSED |
| 10 | Concurrent writers | Release both at the commit boundary, expect one winner, one stale 409 and one stored revision |
| 11 | Unauthorized publication | Refuse omitted, forged and unlisted identities before commit and receipt lookup |
| 12 | Failed imports | Reject invalid scope, dates and sources without changing the approved head or advice |
| 13 | Request and revision | Compare the Lambda response ID, log entry, UI header and immutable revision |
| 14 | Privacy | Check synthetic markers and permitted log fields, reject private paths and scan reachable Git history for secrets |

The tests use simulated IAM and a simulated CloudWatch transport. The local UI check uses the page's formatting function. Inspect the actual page and sanitized logs before recording. Review the diff for real names, addresses, raw uploads and identifying details by hand too. A secret scan cannot prove absence of personal information.

## Reviewed AWS replay with D

1. Wait for #38 and #36 and confirm the deployed commit with D. Use two isolated demo stacks with fresh revision 0, one per order. Keep unrelated publishers out. Never reset a table serving requests. [Consistent scans lack snapshot isolation](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_Scan.html).
2. For each stack set AWS_REGION, API_URL (API Gateway origin), LOG_GROUP and TABLE_NAME privately from the same deployment. Use an AWS CLI v2 session with logs:FilterLogEvents and dynamodb:GetItem scoped to the demo resources. Keep credentials, reviewer identities and raw events out of recordings.
3. B publishes through the signed reviewer client. Submit, inspect, verify the source, then send the exact version and reviewed clause IDs. A seeded run cannot prove review. For the first stack publish S18, check before, then publish S20 and check after. For the second stack publish S20 then S18 and check late.
4. At each checkpoint refresh C's page, check both children and open Why. Copy the request UUID from the footer and revision from the header. Run the matching command within 15 minutes, before another publication. Allow for CloudWatch delivery. The proof command makes only plan, evidence, log and immutable revision reads.

```sh
node contracts/acceptance/proof.mjs before "$PAGE_REQUEST_ID" 1
node contracts/acceptance/proof.mjs after "$PAGE_REQUEST_ID" 2
node contracts/acceptance/proof.mjs late "$PAGE_REQUEST_ID" 2
```

Save only the successful JSON summaries and deployed commit. Require the same planSHA256 for after and late with opposite orders. A matching revision number alone cannot establish order. The command checks the [Lambda invocation ID](https://docs.aws.amazon.com/lambda/latest/dg/nodejs-context.html), route, status, revision, review time, both stored snapshots and original sources. A stale trace, seed-only record or missing evidence fails. Treat live IAM denial, overlapping writes and retries as separate checks for D's isolated AWS run. The proof command never attempts them.

## Handoff

- **Shivam** — For the same issuer and series, compare issue dates within each applicable grade, topic and original exam date. Arrival order has no priority. Conflicting equally current dates retain both sources and leave the date unknown. See the [publish command](../requests/publish-s20.json).
- **Tuhin** — Compare [before](../responses/before.json), [after](../responses/after.json), [late](../responses/late.json) and [22 January](../responses/moved-today.json). Keep each Why link tied to the displayed plan revision.
