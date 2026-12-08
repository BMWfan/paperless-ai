# Owner-gated live currency diagnostic v2 (SPEC #20)

Owner approved this M plan and exactly one new measurement up to EUR 0.10 on
1 December 2026. Branch `test/issue20-live-currency-v2` prepares the code only;
its exact merge, successful main validation, owner-configured approved SHA and
the existing protected environment review must precede that run. The November
and first December measurements/fixtures/scores remain unchanged.

## What this profile measures

The existing manual `model-regression.yml` gets explicit mode
`currency-stages-v2`; default/legacy modes keep their original contracts.
The eight offline v2 cases and default/strict policies are reused. The real
analyzer runs against synthetic local Paperless metadata, learning disabled;
no writer/PATCH or production/Azure instance is used. The existing GPT-4.1-mini
snapshot, endpoint and conservative reservations allow eight attempts total,
one per case, <=10,000 input/1,000 output tokens each and a shared USD 0.05 cap.
Failed attempts keep their reservation; HTTP retries do not pass the meter.
A source/usage/model/cap failure stops further model requests.

Recheck official pricing and availability immediately before execution: input
<=USD 0.40/1M, output <=USD 1.60/1M and effective EUR/USD including charges <=4/3.
Worst-case eight requests reserve USD 0.0448 under those assumptions. The
owner's maximum is EUR 0.10; free daily tokens are not a billing guarantee.
The snapshot is announced for shutdown on 14 January 2027; never substitute
another model or use Azure if unavailable. No automatic rerun is authorized.
The default real transport also requires GITHUB_ACTIONS and an exact matching
MODEL_REGRESSION_SHA. Unit tests always inject a synthetic transport explicitly.

## Preserved evidence and bounds

The transport captures only request bodies and response entity bytes, never
headers/API-key environment values. Raw response bytes are base64 encoded with
SHA-256 and a responseComplete flag. Fetch may have decoded HTTP compression;
this is response-body evidence, not a wire capture. Bodies are streamed and
limited to 64 KiB before the existing meter/parser sees them. A too-large or
interrupted stream retains at most a bounded, explicitly incomplete prefix;
its digest identifies that prefix, not an unavailable complete response.
Invalid UTF-8/JSON, wrong snapshot and unbounded/unreconciled usage stay
unmeasured. Input/output counters must be integer and within reservations;
when total_tokens is supplied it must exactly equal their sum.

A literal/JSON-escaped reflection of the known test key is refused **before**
raw bytes are preserved or forwarded. The report then contains only refusal
metadata, no reflected body. The guard also checks simple known-key base64/hex
forms; this is credential screening, not a claim to recognize arbitrary
encodings. No provider error message is copied into report exceptions.

Each measured row records its frozen case and native/configured default policy,
original request JSON and digest, captured response bytes/digest, analyzer
suggestions, shared normalization, application-conversion projection and the
shared pure outcome. Canonical arrays, discarded null/array/placeholder
proposals and whitespace-obscured duplicates retain v2's conservative scoring.
An instruction to abstain is not a semantic enforcement guarantee. Counts from
failed/stopped/missing cases must not be discarded. Cleanup failure also blocks
sample qualification. A valid all-match sample is still UNQUALIFIED for general
unattended extraction, and hashes alone do not authenticate that an API call
occurred. Reports are capped at 2 MiB; bounded maximum-size controls verify the
complete eight-response report fits that cap.

## Offline audit

The common `currencyProtocol.ts` has no harness/provider imports. Both the hard
offline synthetic runner and new live adapter use its same policy and grader;
the synthetic runner never gains a live mode. The offline audit imports only
the pure JSON/suggestion parser and source projection loader, not the analyzer,
provider or application harness. Tests run it in an isolated checkout where
those provider/analyzer files do not exist.

```sh
node --import tsx scripts/audit-currency-live.mjs model-regression-report.json \
  --source-sha <exact-reviewed-source-SHA>
```

Use Node22 and installed development dependencies (including TypeScript).
The explicit reviewed Git source and fixture objects must already exist.
Git lazy fetching and remote protocols are disabled. The auditor refuses a
nonregular/FIFO/oversized report or parser/grader code differing from that
reviewed source; check out its pinned auditor/source to replay in the future.
It obtains the actual monetary normalizer and converter function from fixed
paths at that source SHA and executes only those reviewed functions in a
minimal VM without process/require/fetch. The converter TypeScript is transpiled
locally. A VM is not a trust boundary for arbitrary code: do not supply an
unreviewed source SHA. Report text never supplies code or source paths. Only
monetary field projections are supported and value lengths are bounded.

The audit recomputes policy/source bindings, response/request hashes, usage,
reservations and scoring. Mandatory stops are derived from raw source evidence
(including wrong snapshot, invalid usage, incomplete/invalid answers), not just
recorded flags; later attempts after such a stop are rejected. It reparses the original answer and reproduces all
three stages using the reviewed source functions. Request checks bind the
model/output cap, bounded text-only message format, case text, policy description
and default instructions. The entire original request remains inspectable;
these checks are not independent re-execution of the whole dated prompt builder
or a cryptographic proof of a server request. Positive values and correct
omissions are separate. Missing rows remain visible. Exit 0 means a valid
complete all-match diagnostic, 1 valid negative/partial/unmeasured, 2 invalid
or unavailable evidence/source. No result authorizes automatic promotion.

## Recovery and durable archive

The workflow uploads the original JSON for 90 days **before** the offline audit
and retains the audit even if the sample fails. With explicit `--emit-source`,
the audit also emits exact source-file bytes as `sourceReportBase64Chunks`,
4096 base64 characters per chunk, only for an internally valid report. Decode
and verify against reportSha256 to recover the original bytes through API job
logs without a large single log line. This flag is only for this synthetic
report; never use private documents. Ordinary offline audits do not expose
source bytes. Refused/invalid inputs do not emit source chunks.

After the one approved run, read back and verify the source/audit and commit
those unchanged bytes as versioned evidence in a follow-up PR on the approved
branch. Artifact retention alone is not permanent archiving. A failed sample
keeps its errors, partial/unknown usage and negative outcome; never rerun it
because the score is disappointing. The older 6/8 is neither re-scored nor
presented as a clean two-model-error baseline. No measured v2 result exists
until the gated live run and actual archive verification complete.

## Tests, compatibility and rollback

Offline tests cover transport/source integrity, raw bytes and caps, interruptions,
secret reflection including JSON escapes, optional total reconciliation, one
HTTP attempt/shared budget stops, malformed/multiple/discarded proposals,
wrong snapshots, missing usage, case binding, stage tampering, archival recovery,
CLI source drift, unavailable Git objects, oversized files and FIFOs. Real
model calls are never part of these tests; mock token counters are not billed
usage. Existing amount/legacy audit profiles remain independently tested.

Only optional development tools/tests/docs and the explicitly scoped manual
workflow change. Application defaults, metadata writers, user configurations,
databases, provider choices and production installations remain untouched.
Rollback removes the new mode/helper/auditor and restores synthetic helper's
old inline grader; preserve old reports and source references. No new access,
GitHub protection, secret, release/image or deployment change is authorized.
