# Project status — EPIC #12 learning and metadata quality

This is a dated status/audit document, not a merge, release or deployment
authorization. GitHub issues, PRs and their reviewed heads remain the source of
truth. Historical evidence stays historical and is not silently reinterpreted.

## Current handover snapshot (1 December 2026)

Main `fe41ba9d265d3950227c1e751699f8833b884f2f` includes owner-approved PR64-66:

- preserved original bounded GPT-4.1 mini measurement evidence,
- corrected offline currency contract interpretation boundaries,
- prepared the bounded live V2 adapter/audit path.

Main CI, native integration and policy checks are green for this integrated
state. This is still not a new qualified semantic extraction result.

The older missing-eight-case artifact problem remains historical. Current
December evidence is versioned with explicit currency/normalization limits:

- [model-regression protocol and status](model-regression.md)
- [archived GPT-4.1 confirmation evidence](quality/gpt41-confirmation-2026-12-01/README.md)
- [owner-gated live V2 profile](live-currency-v2.md)

## Current integration baseline (30 November 2026)

Main `02cbf3293b48f9ea633fc4fe10c3f9bf26124f01` kept the approved learning and
metadata behavior and additionally integrated:

- PR59: read-only contract metadata overview,
- PR60: explicitly confirmed local calendar data behavior,
- PR58: model-free quality-report auditor (no model, learning or writer change).

Main checks for this baseline were successful:
[CI](https://github.com/BMWfan/paperless-ai/actions/runs/46387557733),
[native integration](https://github.com/BMWfan/paperless-ai/actions/runs/46387557756).
No release or production change follows from these validations.

## EPIC baseline retained (26 November 2026)

Base reference: main `6ceafca36419f877aea52c4342686d05c0dc621d`,
[v4.4.0-learning-v2.6](https://github.com/BMWfan/paperless-ai/releases/tag/v4.4.0-learning-v2.6).
Archived 3.x records remain historical context, not current-runtime proof.

Delivered and integrated:

- learning from explicit confirmed corrections including history/revocation,
- bounded provider-independent learning context in upstream4 analyzer,
- typed custom field handling with explicit selection/clearing and provenance,
- guarded native coexistence with real restart/upgrade verification,
- isolated synthetic CI and published CPU test build.

## Open scope and owner gates

- Issue #20 and EPIC #12 remain open: no qualified autonomous semantic extraction.
- Lifecycle/contract roadmap work remains separated under issue #44.
- Existing quality continuation for #20 proceeds in the already-open PR63 path;
  no duplicate SPEC/implementation paths should be started from this status page.
- One new bounded V2 live test is separately approved up to EUR 0.10 and not yet
  started; owner SHA/environment approval is still required.
- Merge/release/deployment/publication remain explicitly owner-gated actions.

No production documents, production credentials, Azure production context or
Paperless-ngx source patches are part of this EPIC status.
