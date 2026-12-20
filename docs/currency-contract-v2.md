# Currency processing-stage contract v2 (SPEC #20)

The GPT41 sample archived in PR #64 keeps its original 6/8 diagnostic score.
An offline follow-up identified a lower-normalizer versus application-converter
difference and a default-currency versus omission-expectation conflict. This
new development-only protocol fixes what future tests describe and evaluate;
it does not change application prompts, converter behavior, user defaults,
writers, old fixtures, scores, workflows or live model measurement modes.

## Explicit layers and policies

`test/helpers/currencyContractRegression.ts` exercises the real analyzer through
synthetic transport responses, without any real model key or model requests.
It records the supplied **synthetic provider answer**, actual analyzer
suggestions, shared normalization, and projected application conversion as
separate fields. Analyzer suggestions have already passed JSON/suggestion
normalization; they are not described as raw model answers. The report retains
actual sent prompts and field definitions/defaults and hashes the versioned
fixture. Projection calls the existing conversion function, never the writer;
this does not prove native API acceptance or model accuracy.

The eight new cases in `currency-contract-v2.fixture.json` use explicit policies:

- `default-allowed`: a default can supply a currency absent from a proposed
  amount. An explicit document currency is preserved. Native defaults take
  precedence in the existing converter. A conflicting native/configured default
  is refused for prompt grading rather than silently reconciled.
- `explicit-currency`: neither configured nor native defaults are permitted.
  The actual prompt explicitly requires the currency of that same current
  charge, abstention when missing/ambiguous, and no use of historical attachments.
  The expected omission is therefore communicated to the analyzer. This prompt
  instruction is not an implemented semantic guarantee: a proposed bare value
  stays an error, and explicit currency from the wrong attachment stays an error.

Scoring is explicitly `application-conversion-projection`. The lower normalized
value remains separately visible; no retroactive re-scoring of old results.
Unknown/malformed source field shapes and discarded null/array/placeholder
proposals are not correct omissions. Field names are trimmed and case-folded
before checking for duplicate source proposals. This v2
synthetic-answer contract grades canonical `custom_fields` arrays, not every
legacy provider alias. Duplicate source proposals are recorded and rejected
for grading even if the existing analyzer deduplicates field names. Missing,
invalid, wrong, and unexpected values have distinct outcomes. No valid-looking
value is treated as proof of document-role evidence. A caller supplies exactly
one synthetic response per frozen case and an exact source SHA; that metadata
is not cryptographic proof of where the response originated.

## Reproduction and meaningful checks

Use Node22:

```sh
npm test -- test/currency-contract-regression.test.ts \
  test/processing/amount-scope.test.ts test/amount-report-audit.test.ts --maxWorkers=1
```

The transport forwards only GETs to its own ephemeral Paperless fixture server.
Requests for the official model URL are answered directly with caller-supplied
JSON; every other target/method and a second model attempt is refused. No
writer is invoked. The tests additionally install an outer network guard that
rejects non-loopback or non-GET traffic. Reports label `externalModelCalls: 0`,
`writerCalls: 0`, and `origin: synthetic-transport-fixture-not-model-measurement`.
Mock usage is not reported as billable token usage. The supplied synthetic key
has no service credentials, and no process environment key is read.

Checks cover configured EUR, native CHF precedence, explicit USD/CHF retention,
strict EUR representation, currency-absent and historical-currency traps,
missing/invalid/multiple proposals, malformed source answers, unknown/missing
case IDs, and restoring the original transport. Old amount/confirmation audit
suites remain unchanged and continue to test their own original contracts.
The ordinary full PR CI/native ngx matrix remains required; no new CI or paid
workflow mode is introduced by this tool.

## Scope and next decision

These simulated answers qualify the **measurement machinery**, not GPT41 or
unattended extraction. No fresh model accuracy percentage can be inferred.
Any future live profile must explicitly preserve its original response evidence,
select this separately versioned policy contract, retain source/projection
layers, and obtain its own exact-SHA and cost approval. No such run is part of
this change. Do not repair production defaults using these synthetic scores.
Rollback removes only the new development helper/fixture/tests/docs; historical
reports and existing runtime/defaults are untouched. Merge and publication remain
separate owner-approved actions.

## Reproduced comparison report

[Compact control replay](currency-contract-v2-summary.json) was generated from
helper source `a4dd81d93cff3f9a192c5c1d4fb746579c73b4c4` with the fixed synthetic
answers in the unit tests. It retains field/prompt configurations, synthetic
source answers, each processing stage, outcomes, fixture hash and actual prompt
hashes (full messages remain available in the replay function's returned report).
The correct-answer control passes all eight supplied answers by construction;
that is a machinery control, not a model score. The adversarial control produces
missing/multiple/invalid/unexpected outcomes, including the two independently
reviewed regression cases. No attempt is made to convert mock counts into
actual model usage or accuracy. Prompt hashes may change when the replay's
current date changes; policy/stage outcomes must remain stable.
