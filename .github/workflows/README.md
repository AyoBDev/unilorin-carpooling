# CI/CD Pipeline Setup

The `deploy.yml` workflow builds the Lambda bundle on every push to `master`,
deploys it to **dev automatically**, and deploys to **production only after a
manual approval**.

```
push to master ──▶ build ──▶ deploy-dev (auto) ──▶ deploy-production (waits for approval)
```

Deploy method is a fast `aws lambda update-function-code` (code only). It does
**not** run Terraform, so it never changes infrastructure, IAM, or environment
variables — those are still managed out-of-band via `scripts/build-lambda.sh --deploy`.

## One-time setup

### 1. Add repository secrets
`Settings ▸ Secrets and variables ▸ Actions ▸ New repository secret`:

| Secret | Value |
| --- | --- |
| `AWS_ACCESS_KEY_ID_DEV` | Access key for the **unilorin-dev** AWS account (389547485766) |
| `AWS_SECRET_ACCESS_KEY_DEV` | Matching secret key |
| `AWS_ACCESS_KEY_ID_PROD` | Access key for the **production** AWS account |
| `AWS_SECRET_ACCESS_KEY_PROD` | Matching secret key |

Use an IAM user/role scoped to `lambda:UpdateFunctionCode` and
`lambda:GetFunctionConfiguration` on the `carpool-*` functions only —
least privilege, no wildcard admin.

### 2. Create the GitHub Environments (this is the production safety gate)
`Settings ▸ Environments`:

- Create an environment named **`dev`** (no protection needed).
- Create an environment named **`production`** and enable
  **"Required reviewers"**, adding yourself (or a maintainer).

With the required reviewer set, the `deploy-production` job **pauses** and
sends an approval request. Production is updated only after someone clicks
**Approve** in the Actions run. Until then, nothing reaches production.

### 3. (Recommended) Protect the master branch
`Settings ▸ Branches ▸ Add rule` for `master`:
- Require a pull request before merging.
- Require the `build` status check to pass.

This ensures code is only deployed via reviewed PRs, not direct pushes.

## How a release flows

1. Open a PR into `master`, get it reviewed, merge.
2. The pipeline builds the bundle and **auto-deploys to dev**, then smoke-tests
   the dev `/health` endpoint.
3. The `deploy-production` job appears as **"Waiting"** — open the Actions run
   and click **Review deployments ▸ Approve** when you're ready to ship.
4. Production functions are updated with the same artifact that passed dev.

## Notes / limitations

- Lint and tests run but are **non-blocking** (the repo currently has a
  pre-existing ESLint v9 / Babel config issue). Make them blocking once that
  tooling is fixed by removing the `|| echo ...` fallbacks in `deploy.yml`.
- The single `lambda.zip` is deployed to every code-bearing function in each
  environment (API handler, stream/SQS triggers, scheduled jobs) since they
  share one bundle with different handler entrypoints.
- To ship infrastructure changes (new resources, IAM, env vars), still run
  `./scripts/build-lambda.sh --deploy <stage>` locally with the required
  secrets exported.
