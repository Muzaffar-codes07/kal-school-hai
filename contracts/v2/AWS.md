# AWS integration review · v2

**Ready for isolated integration testing.** The shared replay, its Python exporter and existing SAM deployment stay on v1. Package the Node modules with the locked dependencies. Give the three Lambda entry points separate IAM roles. [`infra/v2-template.json`](../../infra/v2-template.json) defines that stack. It has not been deployed. Keep registry administration and AI off the public API.

| Entry point | Configuration | Intended access |
|---|---|---|
| `src/api/v2.handler` | `KSH_V2_TABLE` | Read the v2 marker, current policy and feeds. Read and transact on school and receipt keys. Allow a condition check on the active policy. No policy writes or model access. |
| `src/api/policy-admin.handler` | `KSH_V2_TABLE` | Only a trusted provisioning principal may invoke this function. Allow transactional writes to the policy partition and a condition check on the v2 marker. No school, receipt or feed writes. |
| `src/api/notice-assistant.handler` | `KSH_REVIEW_MODEL_ID` | A private ingestion role invokes it. Allow Bedrock invocation on the chosen model or approved inference profile. No table access, policy administration or publication. Set a Lambda timeout above the 45-second SDK deadline. |

## 0 · A table of its own

v2 works only on a table that holds its marker, `TABLE#GENERATION / V2` with `generation: ksh-v2` and `schema: 1`. Without it every route returns HTTP 503 STORE_UNAVAILABLE and the policy function returns `STORE_UNAVAILABLE`. Reads check it first. Each publication and policy activation checks it again inside its transaction. A wrong `KSH_V2_TABLE`, such as the replay table, is neither read as a school nor written.

```sh
KSH_V2_TABLE=<TableName> node infra/init-v2.mjs <schoolId>
```

This marks a new table and creates the campus at revision 0. It refuses a table that holds anything else, so the replay can't be marked by mistake. Only a person with their own credentials runs it. No Lambda role may write the marker.

## 1 · Drafting and independent review

Use the private assistant only for a public, pre-screened, redacted page from an authenticated notice. The caller verifies the PDF and supplies its SHA-256. No child details, home locations, credentials or private messages. Disable content logging and check account-level [Bedrock invocation logging](https://docs.aws.amazon.com/bedrock/latest/userguide/model-invocation-logging.html) before use. No raw invocation events or model responses in app logs.

Example input for a fictional page follows.

```json
{
  "page": 2,
  "sourceDigest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "language": "hi",
  "publicText": "Class VII brings models on Friday."
}
```

The [Converse](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html) call proposes literal quotations, audience and date excerpts, a summary and translation. A successful result is always `NEEDS_REVIEW`. The source digest is echoed for correlation. Check every quote and interpretation against the original, including negations, grade boundaries, optional language and effective dates. Treat output as untrusted text. An unavailable model or rejected response leaves manual review available. No runtime decision depends on Bedrock.

## 2 · Activate a versioned policy

A reviewer independently checks [the manifest](policy.json), including school, timezone, reviewers, origins, authority effects, maximum ages, evidence summaries, and all structured facts. Recompute the PDF fingerprint separately. A registry fingerprint detects edits after review. It cannot prove that an interpretation is true or authenticate a person.

Run from the repository root. Both commands are offline.

```sh
node contracts/v2/inspect.mjs contracts/v2/policy.json
node contracts/v2/inspect.mjs contracts/v2/policy.json event-day
```

The first prints the canonical fingerprint for a reviewer to record in a protected approval record. The second materialises the [draft](notice.json) from the reviewed facts. Only a trusted administrator should pass the checked manifest as `config`, the independently recorded fingerprint as `approvedDigest`, and the current version as `previousVersion` to the private policy function. Use null for the first activation. Never automatically approve a digest calculated from an incoming draft. IAM and the approval process are the trust boundary.

The administrator transaction conditionally replaces `POLICY#<schoolId> / ACTIVE` and creates the write-once `VERSION#<version>` under the same PK. Replacing a version requires a new version identifier. Reverting means issuing another version. Registry activation does not publish a school plan. Existing revisions keep their original evidence. Corrections and withdrawals require publication.

## 3 · Publish and resolve

A reviewer submits the materialised notice, checks the preview and confirms the entire draft version. The server revalidates all facts, source digest, dates, grade scope and locations. A changed fact or omitted clause returns HTTP 422 INVALID_NOTICE. Model output does not meet this schema.

The v2 [DynamoDB transaction](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html) checks the active version, digest and policy contents while replacing HEAD, marking the exact pending draft, and creating history and the receipt. A stale policy returns HTTP 409 `{"error":"STALE_POLICY"}`. Refresh and review the new draft. Retry a lost response using the original command and key. An authorised retry recovers a prior receipt after a policy change, also when the first attempt finishes while the retry is being handled. The same key with another command returns KEY_REUSED. Historical evidence includes its source digest and policy version.

## 4 · Advisory writers and proof

Use `SK=YYYY-MM-DD` for each independently permissioned feed. Under `PUBLIC#<schoolId>` write news and weather. Under `ORDER#<schoolId>` write official orders. Under `TRAFFIC#<schoolId>` write reviewed transport advisories. Each envelope needs schoolId, area, day and policyVersion. An order envelope also needs `checkedAt`, one time per office: `{"district": "2027-01-07T14:01:00Z"}`. Write it after every successful check, also when there are no orders, and leave it alone when a check fails. A time older than that office's `maxAgeSeconds`, missing or in the future counts as a failed check. Refresh envelopes after each policy update. Missing, expired and mismatched feeds never assert an all-clear. No active feed can rewrite school attendance.

The template gives each feed its own writer role, limited by `dynamodb:LeadingKeys` to PutItem on its own partition. `tests/integration/v2-template.test.mjs` compares the roles with every call the code makes. It can't prove that AWS enforces them.

Before a live claim, verify the region and selected model, deny cross-writer access, exercise real IAM identities, repeat the policy race and lost-response test on the isolated stack, inspect redacted logs, and compare request ID, school revision and historical evidence. Test translations with a bilingual reviewer. Validate the v2 adapter against the storage owner's shared key layout whenever that layout changes.
