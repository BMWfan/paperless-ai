# Next quality work: evidence-gated plan

Status: planning only, 1 December 2026. [SPEC #20](https://github.com/BMWfan/paperless-ai/issues/20)
remains open under [EPIC #12](https://github.com/BMWfan/paperless-ai/issues/12).
This document is the owner-requested documentation scope for
[draft PR #63](https://github.com/BMWfan/paperless-ai/pull/63), not approval
of a runtime change. Reviewed main snapshot:
`fe41ba9d265d3950227c1e751699f8833b884f2f`. This PR's branch started before
that snapshot; links below identify the snapshot explicitly rather than
implying that it is already present on the branch.

## Soll / Ist

| Desired outcome | Current state and limits |
| --- | --- |
| Reliable, document-specific field extraction, including correct omissions and current versus historical values | Not qualified for unattended use. Format-valid values, literal matches and native API acceptance do not establish semantic ownership. Historical identifier, date and amount failures and rejected candidates remain evidence, not activated solutions. See [#20](https://github.com/BMWfan/paperless-ai/issues/20) and [historical quality results](https://github.com/BMWfan/paperless-ai/blob/fe41ba9d265d3950227c1e751699f8833b884f2f/docs/quality-results.md). |
| Protect confirmed corrections and make uncertain external changes reviewable | Existing learning, provenance, explicit review and typed field paths must be retained. Paperless-ngx owns documents and definitions; Paperless-AI handles suggestions and review. The [architecture](https://github.com/BMWfan/paperless-ai/blob/fe41ba9d265d3950227c1e751699f8833b884f2f/docs/ARCHITECTURE.md) and [field contract](https://github.com/BMWfan/paperless-ai/blob/fe41ba9d265d3950227c1e751699f8833b884f2f/docs/custom-field-preview.md) describe existing paths, not a new quality guarantee. |
| Compare currency outcomes at the correct processing stage and policy | [PR #64](https://github.com/BMWfan/paperless-ai/pull/64) preserves the original 6/8 diagnostic and its analysis. Its lower normalizer differs from application conversion, and the prompt's default-currency policy conflicted with an omission expectation. The old score is unchanged, not two established pure-model failures. [PR #65](https://github.com/BMWfan/paperless-ai/pull/65) added an offline V2 contract with separate source, analyzer, normalization and conversion stages and default/strict policies. Supplied synthetic answers test machinery, not model accuracy. |
| Obtain independently auditable live V2 evidence | [PR #66](https://github.com/BMWfan/paperless-ai/pull/66) added bounded raw-source capture and offline audit, without changing production defaults or writer behavior. **Actual V2 result pending** until the separately managed run's exact source SHA, run, original report and verified hashes are supplied to #20. Green CI and synthetic controls do not establish a model result or qualify unattended extraction. |
| Incrementally observe native changes without losing provenance | This is a shared open dependency of #12 and [lifecycle EPIC #44](https://github.com/BMWfan/paperless-ai/issues/44), not a delivered change feed. Coordinate one separately scoped plan with #44; do not build a second synchronizer here. Until then, unknown external changes remain reviewable and no continuous synchronization is assumed. |

The [historical report](https://github.com/BMWfan/paperless-ai/blob/fe41ba9d265d3950227c1e751699f8833b884f2f/docs/quality/gpt41-confirmation-2026-12-01/README.md)
retains its original bytes and score. Do not re-score it, infer missing raw
provider answers or claim native PATCH acceptance from conversion projection.
Earlier independent reports and unpromoted candidates remain unchanged.

## Ordered next steps and decision gates

1. **Wait for evidence.** Codex separately manages the single authorized live
   V2 measurement and archive; this PR does not dispatch, repeat or operate it.
   Record no result until #20 supplies the verified run, exact reviewed source
   SHA, original report and hashes. If evidence is incomplete or invalid, keep
   the affected cases unmeasured; do not substitute a new run.
2. **Analyze actual cases offline.** Use the reviewed V2 auditor and source
   evidence to distinguish provider answer, analyzer suggestion, normalization
   and application conversion, policy, omissions and failures. Compare only
   against the applicable frozen V2 contract. Preserve negative results and
   separate transport/contract failures from observed semantic failures.
3. **Propose one bounded S/M runtime package only if warranted.** Identify the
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
