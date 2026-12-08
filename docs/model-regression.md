# Model regression measurement (SPEC #50)

The optional measurement exercises the current document analyzer and OpenAI
provider on four fixed confirmation documents from the synthetic extraction
corpus in #20. Each snapshot sees each document once without and once with
confirmed references from the disjoint training split (16 planned analyses).
This is a bounded regression sample, not a qualification of model quality.
The regular PR checks remain authoritative for metadata writing and protection.
The measurement never invokes the writer, accesses a real Paperless instance,
or changes the configured production model.

## Offline check

Run `npm test -- test/model-regression.test.ts --maxWorkers=1` under Node 22.
It uses synthetic HTTP responses and a local Paperless fixture. No key is needed.

## Owner-approved measurement

1. Review the exact commit, including its workflow, dependencies and fixture
   code. Use a branch in the repository itself. Configure the protected
   `model-regression` environment with required reviewers, deployment-branch
   restrictions, the environment-only secret `MODEL_REGRESSION_API_KEY` and
   variable `MODEL_REGRESSION_APPROVED_SHA` set to the reviewed SHA.
2. Verify the pricing and conversion assumptions below. After explicit cost
   approval, dispatch the workflow on the reviewed branch with `reviewed_sha`
   set to that full SHA. The workflow requires a match between the input, the
   owner-configured SHA and the checked-out commit. Do not use GitHub's rerun
   button. A new dispatch is a new billable run and needs separate approval.
3. Download the short-lived `model-regression-<SHA>` artifact. It lists the
   corpus hash and case IDs, snapshots, per-arm suggestions and field scores,
   request hashes, durations and reported usage per attempt. Wrong identifiers
   copied from a training reference, absent from the source, or marked forbidden
   are reported separately. Failed API calls or budget stops leave explicit
   unmeasured rows. Compare matched rows across SHAs using the same protocol.

GitHub requires this workflow file on the default branch before a
`workflow_dispatch` is available. Until then, standard PR CI validates only
the offline tests. Creating this workflow does not authorize its installation
on the default branch or a live run.

## Budget

| Snapshot | Input USD / 1M | Output USD / 1M |
| --- | ---: | ---: |
| `gpt-4.1-mini-2025-04-14` | 0.40 | 1.60 |
| `gpt-5.4-mini-2026-03-17` | 0.75 | 4.50 |

Standard text pricing checked on 2026-11-21 against
[GPT-4.1 mini](https://developers.openai.com/api/docs/models/gpt-4.1-mini)
and [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini).
Do not run if those prices have increased or if the effective EUR per USD
including taxes and fees exceeds 4/3. The shared USD 0.75 reservation limit
assumes that conversion ceiling to stay within EUR 1.

The HTTP boundary allows at most 24 attempts across both snapshots, with at most
10,000 input and 19,000 output tokens reserved per attempt. It conservatively
reserves the UTF-8 byte length of the entire text-only request as input tokens
plus 1,024 tokens for protocol overhead. The output reservation comes from the
request's explicit cap and includes hidden reasoning where applicable. Failed
attempts do not release their reservation. Retries go back through the same
check. Redirects, tools, unrecognized request fields and unbounded output are
rejected. Reported usage outside the reservation stops further calls.

Remove the optional workflow and its test helpers to roll back the measurement.

## Offline eight-case report audit (SPEC #20)

The confirmation-v1 auditor reads an **existing JSON report** and the frozen
fixtures from its exact, separately reviewed source commit. It never imports the
analyzer/provider/harness, sends HTTP requests, reads API keys or starts a
model. Fetch the reviewed source commit and its fixture blobs separately if they
are not present locally. The child Git process disables lazy fetching and remote
protocols; absent promised blobs in a partial clone cause exit 2 rather than an
automatic fetch.

```sh
node --import tsx scripts/audit-amount-report.mjs model-regression-report.json \
  --source-sha e998c61247c6fa9bc42e48d1e8df33cc28275f26
```

Use Node 22 with the repository's existing dependencies. The explicit SHA must
match the report; the CLI reads the pair/confirmation fixture blobs from that
Git commit, not today's working-tree fixtures. Only the frozen eight-case
`amount-scope-confirmation-v1` / GPT-5.4 mini snapshot is supported. Other
protocols require their own reviewed contract. Input must be a regular file and
is capped at 1 MiB. The CLI checks the opened descriptor and reads at most the
limit plus one rejection byte, so growth after the size check cannot cause an
unbounded read. Pipes/devices are refused without reading their data;
nonblocking open prevents a FIFO from blocking before the descriptor check.

The audit verifies case identity, document/description/expected values, duplicate
and unknown cases, model/protocol/SHA, recorded scoring, one-attempt bounds,
reservation arithmetic and measured usage. Missing cases and failed/stopped
attempts stay unmeasured. Positive accuracy and correct omissions are separate;
wrong current/attachment amounts, missing values, invalid normalization and
multiple proposals are not silently converted into correct omissions. Reported
tokens cover only attempts with reconcilable usage; reservations are not billed
usage. No source-position or document-role accuracy is inferred from a literal.

Exit codes: **0** = internally valid, complete, all eight sample values match;
**1** = internally valid but mismatching/partial/unmeasured sample; **2** = invalid
report/arguments or unavailable source fixtures. Even exit 0 is a diagnostic
sample, **not** general qualification or permission for unattended extraction.
Report and fixture hashes identify the bytes audited; they do not authenticate
that an API call occurred. Original report bytes are never modified. Full raw
provider responses/request bodies are absent from the existing report, so the
auditor cannot reconstruct them or independently recompute request hashes.

Verification uses synthetic reports, including tampering, partial results,
missing usage, CLI exit codes, exact/oversized regular inputs, a FIFO without a
writer, and a local-only promisor clone with missing blobs (no fetch permitted).
A real archived report still has to be supplied for its actual outcome to be
audited; no new inference is authorized or needed. No workflow, permission,
application, writer or schema changes are made. Revert the audit
helper/CLI/tests and this section to roll back the development tool.

### Audit the existing confirmation report inside GitHub

The manual `quality-report-audit.yml` workflow additionally supports existing run
`45246852744`, artifact
`model-regression-e998c61247c6fa9bc42e48d1e8df33cc28275f26`. Other run IDs keep the
historical report-audit path. This mode does not start another measurement or
model, and uses the existing `contents: read` / `actions: read` permissions.

The owner-approved temporary branch is `chore/issue20-existing-report-audit`.
After explicit approval, dispatch the existing workflow on that branch with
`run_id=45246852744`. The current task authorizes exactly one such dispatch; it
is not an automatic retry schedule or a merge/publication authorization.
The workflow downloads the original JSON and immediately retains an unchanged
copy as `existing-confirmation-source-<new-run-id>` for 30 days. It prepares the
pinned source via a separate authenticated checkout and local object fetch;
the auditor itself remains offline. Node 22 dependencies are installed with
lifecycle scripts disabled; no provider credentials or model runtime are used.

Only validated audit JSON is printed, with hashes and case results. The audit
JSON is also retained as `existing-confirmation-audit-<new-run-id>`. Exit 1 means
a valid mismatch/partial/unmeasured sample and intentionally fails the audit
step; it is not an infrastructure success or model qualification. Exit 2 means
invalid/unavailable input or fixtures. Original bytes are preserved before
this step even when the audit fails. Never infer case outcomes from the job's
success/failure alone; inspect the JSON.

No application or release workflow changes are involved. Main retains the old
workflow until a separately approved merge. Rollback is discarding this branch
or reverting the workflow/docs/policy-test changes; report copies already made
remain as evidence until their artifact expiry.

## Bounded GPT-4.1-mini confirmation (SPEC #20, 1 December 2026)

Owner approved this separate measurement plan and a maximum EUR 0.10 for one
manual execution. Branch `test/issue20-gpt41-confirmation` adds mode
`amount-scope-confirmation-gpt41`, snapshot `gpt-4.1-mini-2025-04-14`, protocol
`amount-scope-confirmation-gpt41-v1`. The same eight frozen synthetic cases
(four values, four required omissions) exercise the real analyzer without a
writer or production/Azure access. This is a new measurement, not recovery of
the expired November report, and not a general accuracy qualification.

The fixed profile permits eight HTTP attempts in total and one per case, input
reservation <=10,000 tokens and output <=1,000 per attempt, with a shared USD
0.05 reservation cap. Failed attempts retain their reservation. A rejected
retry, model/usage mismatch or reservation failure stops all further model
requests. At the documented price ceilings of USD 0.40/1M input and 1.60/1M
output, the eight-call worst case reserves USD 0.0448. Recheck pricing before
execution and refuse if effective EUR/USD including charges exceeds 4/3.
Free token eligibility is not assumed to be a billing guarantee.

Use the existing protected `model-regression` environment, exact reviewed SHA,
manual dispatch and test-key binding. Live policy read on 1 December permits
only `main`; executing this new mode therefore requires the separately
approved merge first. Do not expand its branch policy to run the feature branch. Its approved SHA must be configured by
the authorized environment owner after code review. No access or protection
changes, retries or second measurement are authorized. Do not select the
legacy GPT-5.4-mini mode or baseline (which uses multiple models).

The existing workflow retains source JSON and audit output for 90 days. The
new offline audit contract is explicitly selected; the old GPT-5.4-mini
contract remains unchanged. Validated synthetic report contents and hashes
are exposed with the audit in job logs so the agent can retrieve them through
the GitHub connector, even if archive download is unavailable:

```sh
node --import tsx scripts/audit-amount-report.mjs model-regression-report.json \
  --source-sha <exact-measurement-SHA> --gpt41
```

This explicit flag also emits the source report, including synthetic document
text and normalized suggestions, when integrity checks pass. Use only the
synthetic confirmation report, never private documents. Missing/raw provider
responses remain unavailable. Positive values and correct omissions are
reported separately, along with wrong/unmeasured cases and actual usage.
Exit 1 retains a failing sample; exit 2 refuses invalid data. No outcome is
silently dropped. A failed measurement step still attempts report upload and
offline audit. Artifact retention is temporary: after the single run, retrieve,
hash/read back and commit the original report and audited results as versioned
evidence in this draft PR before considering the work complete. Until that is
done, no permanently archived result or measured accuracy is claimed.

Rollback removes this optional test mode and its workflow/docs/tests; old
protocols/history, application behavior, learning and stored documents remain.
Merge, release and deployment remain separately approved actions.

Pricing and snapshot checked against the official OpenAI model page on
1 December 2026: USD 0.40/1M input and USD 1.60/1M output.
[Deprecations](https://developers.openai.com/api/docs/deprecations) lists this
snapshot for shutdown on 14 January 2027; do not silently substitute another
model if the snapshot is unavailable.

## Separate offline currency contract v2

[Currency processing-stage contract](currency-contract-v2.md) describes the
owner-approved follow-up to the archived GPT41 diagnostic: distinct analyzer,
normalization and application-conversion projections, explicit default/strict
policies, and synthetic-only replay. It adds no live workflow mode or new model
calls and never rewrites the older frozen contracts or their measured scores.

### Measured GPT41 outcome (1 December 2026)

[Versioned original report, audit and analysis](quality/gpt41-confirmation-2026-12-01/README.md)
record the single approved run 46591642032: eight measured cases, six matches,
two currency-related mismatches, no unmeasured cases. Integrity valid; exit 1
is the expected negative-quality result. No automatic rerun or promotion.

The follow-up offline [currency-contract analysis](quality/gpt41-confirmation-2026-12-01/README.md#follow-up-contract-check-offline-1-december-2026)
finds a lower-normalizer versus application-converter mismatch and a configured
currency-default versus omission-expectation conflict. Keep 6/8 as its frozen
historical score, not a clean measure of two pure-model failures. Fix the
measurement contract before proposing a production currency change.

The offline v2 contract is now integrated via [PR #65](https://github.com/BMWfan/paperless-ai/pull/65) on main `c2274851f59d3dd477b21f859d5cdc26150d6017`. These archived v1 bytes and scores remain historical evidence. No live v2 measurement or new quality improvement has been established.

## Prepared live V2 profile

[Owner-gated currency diagnostic v2](live-currency-v2.md) describes the optional
`currency-stages-v2` mode, bounded raw source capture and offline audit. The
existing protected manual workflow and one newly approved EUR 0.10 maximum
remain mandatory; implementing this mode does not dispatch it or authorize its
merge. Original profiles and historical results are not reinterpreted.
