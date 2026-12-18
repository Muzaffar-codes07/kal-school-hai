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
| `POST /plans/resolve`, `GET /revisions/{revision}/evidence/{clauseId}` | Anyone | Waiting for `src/api` |
| `POST /notices`, `GET /notices/{noticeId}`, `POST /notices/{noticeId}/publish` | Reviewer, with AWS sign-in | Waiting for `src/api` |

All routes start with `/v1/schools/{schoolId}`. Browsers may call the API from the hosted page, and from `npm run web` on your own computer.

To publish the parent screen, or update it after a change in `web/`:

```sh
SITE_ID=<SiteId> API_URL=<ApiUrl> node infra/publish-web.mjs
```

It fills in the live API address, leaves out the local server and the tests, and waits until the new version is live on `SiteUrl`.

We use Amplify because AWS blocks CloudFront on new accounts until Support verifies them.

To delete everything: `sam delete --stack-name kal-school-hai --region ap-southeast-2`.
