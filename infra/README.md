# Infra

Owner: D · Muzaffar. One stack in Sydney (`ap-southeast-2`), the region this AWS account is set up in: the website (Amplify Hosting), HTTP API, Lambda, DynamoDB table and logs kept for 7 days.

You need the AWS CLI and SAM CLI. Run everything from the repo root.

```sh
aws login --region ap-southeast-2            # opens the browser, no keys to copy
npm install
npm run test:aws                            # store tests on a temporary table, deleted afterwards
sam build -t infra/template.yaml
sam deploy --stack-name kal-school-hai --region ap-southeast-2 --capabilities CAPABILITY_IAM --resolve-s3
```

The deploy prints `SiteUrl`, `SiteId`, `ApiUrl` and `TableName`. Load the first notice, then check it:

```sh
TABLE_NAME=<TableName> node infra/seed.mjs S18
curl -i <ApiUrl>/v1/schools/sanskriti/status
```

The reply shows the live revision. Its `x-request-id` header matches the request in the Lambda logs.

| Route | Who can call it | Ready |
|---|---|---|
| `GET /status` | Anyone | Yes |
| `POST /plans/resolve`, `GET /revisions/{revision}/evidence/{clauseId}` | Anyone | Yes |
| `POST /notices`, `GET /notices/{noticeId}`, `POST /notices/{noticeId}/publish` | A listed reviewer, with AWS sign-in | Yes |

Nobody can use the reviewer routes until you list them. Each reviewer runs `aws sts get-caller-identity --query Arn --output text`, and you add the result to the deploy:

```sh
sam deploy --stack-name kal-school-hai --region ap-southeast-2 --capabilities CAPABILITY_IAM --resolve-s3 \
  --parameter-overrides ReviewerArns=<ARN>,<ARN>
```

An ARN contains the account number, so never commit it.

All routes start with `/v1/schools/{schoolId}`. Browsers may call the API from the hosted page, and from `npm run web` on your own computer.

To publish the parent screen, or update it after a change in `web/`:

```sh
SITE_ID=<SiteId> API_URL=<ApiUrl> node infra/publish-web.mjs
```

It fills in the live API address, leaves out the local server and the tests, and waits until the new version is live on `SiteUrl`.

We use Amplify because AWS blocks CloudFront on new accounts until Support verifies them.

## Demo runs

```sh
export AWS_REGION=ap-southeast-2 TABLE_NAME=<TableName> API_URL=<ApiUrl> SITE_URL=<address of the hosted page>
node infra/reset.mjs                        # lists what it would delete
node infra/reset.mjs --yes                  # deletes it for good and goes back to revision 0
node infra/seed.mjs S18                     # first run: the notices in order
npm run test:live -- before
node infra/seed.mjs S20
npm run test:live -- after
```

For the second run, reset again, load `S20 S18`, and check `late`. The final plan must be the same.

**Nobody may submit or publish from the start of a reset until the notices are loaded again.** A reset lists the records first and then deletes them one by one, so it can miss anything saved in between.

`seed.mjs` writes straight to the table and saves no review, so these runs only prove what families read. To prove publishing, a listed reviewer has to submit and publish through the API.

`test:live` only reads. It checks the status, the request ID, which website may call the API, that reviewer routes refuse signed-out callers, and the plan and its sources against `contracts/responses`.

## Competing publishes

```sh
npm run test:races -- draft <stack>               # submits S18 and S20, publishes nothing, shows what to check
npm run test:races -- race <stack> <review code>  # publishes them against each other, for real
```

Both steps take the API and the table from the one stack you name, and refuse a stack with a website, because families may be using it. The first step also stops, before it sends anything, if the school has a revision or either notice already has a draft.

**Use a new stack that nobody else touches, and delete it afterwards** with `sam delete --stack-name <stack>`. This account can host only one website, so deploy it from a copy of the built template without `Site`, `SiteBranch`, their two outputs and the `AllowOrigins` line that names `Site`.

**A person has to review the drafts in between.** Publishing records that the signed-in reviewer checked every clause of those exact drafts, so check each line it shows against the two PDFs first. The review code covers the stack, the draft versions and their full text. If anything differs, nothing is published. Your ARN has to be in `ReviewerArns`.

The race sends each notice twice, all four at once, against revision 0. One notice must win revision 1, the other must get `STALE_REVISION`, and repeating all four must change nothing. Every reply needs its own AWS request ID. The output gives the ID of the winner and of the refused writer, to find in the Lambda log.

**What it proves:** on real AWS, a publish that lost is refused, and retries add no revision. It can't prove that the requests overlapped inside AWS. For that, use the local race in `src/api/publication.test.mjs`, which holds both writers at the commit.

## Match a request to AWS

Every request logs one line with its ID, route, status and revision, and nothing a family sent. Use the request ID shown on the page:

```sh
GROUP=$(aws cloudformation describe-stack-resource --stack-name kal-school-hai --logical-resource-id Logs --query StackResourceDetail.PhysicalResourceId --output text)
aws logs filter-log-events --log-group-name "$GROUP" --filter-pattern '"<request ID>"' --query 'events[].message' --output text
```

In Git Bash on Windows, run `export MSYS_NO_PATHCONV=1` first.

To delete everything: `sam delete --stack-name kal-school-hai --region ap-southeast-2`.

## v2 test stack

**Not deployed, and not checked on AWS yet.** `v2-template.json` is a separate stack for the [v2 contract](../contracts/v2/AWS.md). It has its own table and shares nothing with `template.yaml`. It is JSON so that `npm test` can read it without a YAML package.

| Role | May do |
|---|---|
| API | Read policies, feeds, schools, receipts and the marker. Write schools and receipts |
| Policy admin, no route | Write `POLICY#` and check the marker |
| Order, road and news writers | Write `ORDER#`, `TRAFFIC#` or `PUBLIC#`, each only its own |
| Notice assistant, no route | Call the chosen Bedrock model. No table |

Each function also has a permissions boundary: the most it can ever do, whatever its role says. It caps the log writes SAM adds on its own to the function's own log group. The table is kept if the stack is deleted or the table replaced. Writer and model inputs take one exact ARN each: no wildcards and no lists.

Deploy in this order, so nothing else can write to the table before it is marked:

1. Deploy with every writer input empty and the assistant off. Only the API and the policy admin exist.
2. Mark the table and create each campus. The marker goes in as pending, the table is scanned again, and only then does it become ready. If anything else got in, the marker is withdrawn and the table refused.
3. Deploy again with the writer ARNs that need to exist. Then run the role check.

```sh
sam validate --lint --template infra/v2-template.json
sam build -t infra/v2-template.json
sam deploy --stack-name kal-school-hai-v2 --region ap-southeast-2 --capabilities CAPABILITY_IAM --resolve-s3
KSH_V2_TABLE=<TableName> node infra/init-v2.mjs <schoolId>
sam deploy --stack-name kal-school-hai-v2 --region ap-southeast-2 --capabilities CAPABILITY_IAM --resolve-s3 \
  --parameter-overrides OrderWriterArn=<arn> TrafficWriterArn=<arn> PublicWriterArn=<arn>
```

The notice assistant needs both `ReviewModelId` and `ReviewModelArn`. Leave both empty to keep it off.

Still to verify with real identities: each writer is refused on the other partitions, the policy admin on `SCHOOL#`, unsigned calls on the three reviewer routes, and every v2 route while the marker is missing.
