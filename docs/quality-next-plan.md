# Monetary field evidence and historical plan

The [optional strict currency check](private-inventory.md#strict-monetary-suggestions) addresses the observed omission failure. The following record preserves the original planning and measurement context.

[Issue #20](https://github.com/BMWfan/paperless-ai/issues/20) is the first
quality priority under [#12](https://github.com/BMWfan/paperless-ai/issues/12).
Use the [Agentic Development Framework](AGENTIC-DEVELOPMENT.md) for this
documentation draft (#63). Baseline `aebf659`. No runtime change is approved.

## Verified V2 result

The [single run](https://github.com/BMWfan/paperless-ai/actions/runs/46732811345)
on `fe41ba9d265d3950227c1e751699f8833b884f2f` completed on 1 December 2026.
The offline replay used the original report bytes recovered from the audit
output. Report SHA-256
`06490a313a42e602ed3567516e73301c90aead7c2002bdd97b841e29010c429e`.

| Frozen cases | Correct | Result |
| --- | ---: | --- |
| Positive amounts | 4/4 | All converted as expected |
| Required omissions | 3/4 | One unexpected value |
| Entire sample | 7/8 | Failed acceptance |

In `strict-historical-currency`, the analyzer suggested `68.25` and both
normalization and application conversion retained it. The expected result
was omission. This identifies the first observed mismatch without proving
a unique cause or a native write. Keep the older 6/8 diagnostic separate.

Run the following offline with the verified report at the indicated path.

```bash
node --import tsx scripts/audit-currency-live.mjs model-regression-report.json \
  --source-sha fe41ba9d265d3950227c1e751699f8833b884f2f
```

Replay returned exit 1 with valid integrity, complete evidence and a failed
sample. Exit 2 indicates invalid evidence. Preserve the original report and
audit in a reviewed archive before artifact expiry. This document contains
the result and digest only. The one authorized measurement has been used.

## Scope and evidence

| Desired outcome | Current state and limits |
| --- | --- |
| Reliable, document-specific field extraction, including correct omissions and current versus historical values | Not qualified for unattended use. Format-valid values, literal matches and native API acceptance do not establish semantic ownership. Historical identifier, date and amount failures and rejected candidates remain evidence, not activated solutions. See [#20](https://github.com/BMWfan/paperless-ai/issues/20) and [historical quality results](https://github.com/BMWfan/paperless-ai/blob/fe41ba9d265d3950227c1e751699f8833b884f2f/docs/quality-results.md). |
| Protect confirmed corrections and make uncertain external changes reviewable | Existing learning, provenance, explicit review and typed field paths must be retained. Paperless-ngx owns documents and definitions; Paperless-AI handles suggestions and review. The [architecture](https://github.com/BMWfan/paperless-ai/blob/fe41ba9d265d3950227c1e751699f8833b884f2f/docs/ARCHITECTURE.md) and [field contract](https://github.com/BMWfan/paperless-ai/blob/fe41ba9d265d3950227c1e751699f8833b884f2f/docs/custom-field-preview.md) describe existing paths, not a new quality guarantee. |
| Compare currency outcomes at the correct processing stage and policy | [PR #64](https://github.com/BMWfan/paperless-ai/pull/64) preserves the original 6/8 diagnostic and its analysis. Its lower normalizer differs from application conversion, and the prompt's default-currency policy conflicted with an omission expectation. The old score is unchanged, not two established pure-model failures. [PR #65](https://github.com/BMWfan/paperless-ai/pull/65) added an offline V2 contract with separate source, analyzer, normalization and conversion stages and default/strict policies. Supplied synthetic answers test machinery, not model accuracy. |
| Incrementally observe native changes without losing provenance | This is a shared open dependency of #12 and [lifecycle EPIC #44](https://github.com/BMWfan/paperless-ai/issues/44), not a delivered change feed. Coordinate one separately scoped plan with #44; do not build a second synchronizer here. Until then, unknown external changes remain reviewable and no continuous synchronization is assumed. |

The [historical report](https://github.com/BMWfan/paperless-ai/blob/fe41ba9d265d3950227c1e751699f8833b884f2f/docs/quality/gpt41-confirmation-2026-12-01/README.md)
retains its original bytes and score. Do not re-score it, infer missing raw
provider answers or claim native PATCH acceptance from conversion projection.
Earlier independent reports and unpromoted candidates remain unchanged.

## Ordered next steps and decision gates

1. **Preserve evidence.** Verify archived source bytes against the digest
   above and retain the audit with the run and reviewed source revision.
2. **Reproduce the omission failure offline.** Use a synthetic historical
   attachment with no current currency. Pair it with an explicit current
   amount and a configured-default case. Inspect the provider response and
   analyzer separately before proposing a correction.
3. **Propose a bounded change only if warranted.** Identify the
   specific reproducible case and failure stage, relevant existing code and
   unchanged behaviors; define acceptance criteria, synthetic regression cases,
   compatibility, verification and rollback. If evidence does not justify a
   runtime fix, document the uncertainty instead. Obtain owner agreement on
   the concrete scope before implementation; this plan is not that approval.
4. **Verify the approved package.** Include positive, negative, ambiguous,
   historical-attachment and missing/malformed cases appropriate to the
   observed failure, plus unchanged default/explicit-currency behavior and
   preservation of confirmed learning, provenance, unknown-source review and
   unrelated fields. Distinguish deterministic provider fixtures, real
   unmodified official ngx API integration and live model evidence. Use only
   synthetic documents and the isolated `docker-compose.test.yml` stack; follow
   the [test guide](https://github.com/BMWfan/paperless-ai/blob/fe41ba9d265d3950227c1e751699f8833b884f2f/docs/test-environment.md)
   and Node 22 checks. Record exact tested SHA, results, limitations and any
   unrun tests; do not infer quality from green infrastructure tests.
5. **Review and decide.** Update affected contracts and rollback instructions
   in the runtime package. Any data/configuration migration needs its own
   compatibility and restoration plan; avoid changing existing defaults or
   historical evidence without explicit scope. Independent AI review and
   reviewer-approved exact code merge, release/image publication and deployment
   remain separate owner gates. Neither this plan nor a passing test authorizes
   any of them. #20 and #12 remain open.

No model API, Azure, Qwen, production data, workflow/protection/settings
changes or additional test budget are authorized for this documentation task.
Rollback of this planning-only change is removal of this document; it alters no
runtime behavior or stored data. A later runtime rollback must be specified
against the actual proposed change and must not rewrite preserved reports.
