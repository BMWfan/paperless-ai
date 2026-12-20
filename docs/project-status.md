# Learning, metadata and document lifecycle

Use the [Agentic Development Framework](AGENTIC-DEVELOPMENT.md) and
[project rules](../AGENTS.md). Baseline `aebf659` includes #76. This roadmap
combines #67, its identical draft #68 and the learning status from #69.
Implementation, merge, publication and deployment require separate approval.

## Implemented private-use scope

See [private inventory and field review](private-inventory.md) for the shared
checkpoint, duplicate candidates, calendar provenance, German private review
and hold fields, locally recorded signature status and strict monetary evidence.
The planning record below describes the earlier baseline. External services,
statutory retention rules and automatic document actions remain excluded.

## Learning and metadata (#12)

**First priority is [#20](https://github.com/BMWfan/paperless-ai/issues/20).**
[Draft #63](https://github.com/BMWfan/paperless-ai/pull/63) records the
[completed V2 diagnostic](https://github.com/BMWfan/paperless-ai/actions/runs/46732811345).
Offline verification confirmed 4/4 positive cases and 3/4 required omissions.
The historical-currency case failed. Unattended extraction remains unqualified.
No repeat run is authorized. The expired November artifact targeted by #61
is distinct from both December measurements.

### Evidence at earlier revisions

Main `fe41ba9d265d3950227c1e751699f8833b884f2f` includes owner-approved PR64-66:

- preserved original bounded GPT-4.1 mini measurement evidence,
- corrected offline currency contract interpretation boundaries,
- prepared the bounded live V2 adapter/audit path.

These checks covered that revision. See the separate V2 result above.

The older missing-eight-case artifact problem remains historical. Current
December evidence is versioned with explicit currency/normalization limits:

- [model-regression protocol and status](model-regression.md)
- [archived GPT-4.1 confirmation evidence](quality/gpt41-confirmation-2026-12-01/README.md)
- [owner-gated live V2 profile](live-currency-v2.md)

### Integration baseline (30 November 2026)

Main `02cbf3293b48f9ea633fc4fe10c3f9bf26124f01` kept the approved learning and
metadata behavior and additionally integrated:

- PR59: read-only contract metadata overview,
- PR60: explicitly confirmed local calendar data behavior,
- PR58: model-free quality-report auditor (no model, learning or writer change).

Main checks for this baseline were successful:
[CI](https://github.com/BMWfan/paperless-ai/actions/runs/46387557733),
[native integration](https://github.com/BMWfan/paperless-ai/actions/runs/46387557756).
No release or production change follows from these validations.

### EPIC baseline retained (26 November 2026)

Base reference: main `6ceafca36419f877aea52c4342686d05c0dc621d`,
[v4.4.0-learning-v2.6](https://github.com/BMWfan/paperless-ai/releases/tag/v4.4.0-learning-v2.6).
Archived 3.x records remain historical context, not current-runtime proof.

Delivered and integrated:

- learning from explicit confirmed corrections including history/revocation,
- bounded provider-independent learning context in upstream4 analyzer,
- typed custom field handling with explicit selection/clearing and provenance,
- guarded native coexistence with real restart/upgrade verification,
- isolated synthetic CI and published CPU test build.

## Document lifecycle (#44) — planning baseline

The following slices are already integrated and must not be reimplemented:

- The read-only native contract overview from
  [PR59](https://github.com/BMWfan/paperless-ai/pull/59) (main merge
  `98139958e9a5d2cec684ad66c0ab117e6e95be0b`).
- Explicit, session-bound confirmation of selected native contract dates in
  the existing calendar/iCal feed from
  [PR60](https://github.com/BMWfan/paperless-ai/pull/60) (main merge
  `4e97db7899daac8d7641cc389c8119579598f068`, migration 11).
- The first inventory of counts, missing metadata, server-side filters,
  pagination and source links from [PR56](https://github.com/BMWfan/paperless-ai/pull/56).
- The current V2 measurement/audit work in PRs [#65](https://github.com/BMWfan/paperless-ai/pull/65)
  and [#66](https://github.com/BMWfan/paperless-ai/pull/66). It does not qualify
  unattended semantic extraction.

The private-use decision is confirmed. The legal jurisdiction, retention
policy, deletion exceptions and external notification provider are not
confirmed. Therefore no legal deadline, automatic deletion/destruction,
signature action, email/push delivery or production/model run is part of this
roadmap. Native Paperless-ngx remains the owner of documents, definitions and
workflow writes; Paperless-AI reuses its filtered APIs and the existing
calendar/review/custom-field paths. No ngx fork or patch is planned.

### One shared synchronization dependency

Incremental synchronization is one shared design for EPIC #12 and EPIC #44,
not two synchronizers or two competing specifications. It must use bounded
native metadata cursors/watermarks, explicit source and definition snapshots,
retry-safe local transactions and visible stale/unknown outcomes. Full content
downloads are not the default. A future implementation must first define the
ownership boundary and reconciliation contract, then be consumed by both
inventories.

### Prioritized remaining packages

| Priority | Package and dependency | Observable acceptance criteria | Rollback / safety boundary |
| --- | --- | --- | --- |
| 1 | **Incremental inventory and duplicate candidates**. Depends on the shared synchronization contract; extends PR56 without changing native metadata. | A session-only or explicitly configured run reads only changed native metadata, resumes safely after interruption, reports additions/changes/deletions and groups only deterministic duplicate candidates with source links and explainable keys. Permission errors, cursor gaps and definition changes are visible failures, not zero results. No content/model call is required. | Disable the optional run and discard its local index/checkpoint; native documents are untouched. A complete pre-run local backup and a bounded replay from the last safe watermark are required. |
| 2 | **Reminder presentation**. Reuses the existing calendar/iCal feed and confirmed-date provenance; depends on inventory synchronization only when reminders reference synchronized inventory state. | Existing AI and `contract-confirmed` origins remain distinct; date-only values remain all-day; dismissed entries stay dismissed; the UI and feed clearly identify snapshot/provenance. No second scheduler, subscription token, or reliable external-delivery claim is introduced. | Revert the presentation-only change or disable reminders. Existing calendar rows and iCal credentials remain compatible. |
| 3 | **Private retention/entitlement suggestions**. Depends on an owner-approved private policy, legal-jurisdiction decision, synchronization and visible legal holds/exceptions. | Suggestions show the policy/source, uncertainty and affected documents; no default legal period is invented; every action is an explicit review step. There is no automatic delete, destruction, archive move or notification. | Policy/configuration and local database backup restore the prior suggestions. Never run an older runtime against a migrated database; native Paperless data is not modified. |
| 4 | **Signature discovery**. Depends on provider/API and privacy decisions; investigate existing Documenso/DocuSeal integrations before proposing an adapter. | Discovery is read-only and links a document to a provider status only when the source is authoritative; unknown/offline/provider conflicts remain visible. No signing, sending, signature validation or new signature engine is added. | Disable the provider adapter and remove only its local cache; preserve the source document and existing calendar/review state. |

### Smallest independent next plan: inventory synchronization

Before coding, the owner must approve a focused specification and branch for
the first package above. Its first ordered tasks are: (1) document the native
Paperless-ngx endpoint/filter and pagination contract and the single shared
watermark model with EPIC #12; (2) add synthetic API fixtures for additions,
edits, removals, permission failures, pagination boundaries, retries and
definition changes; (3) implement a local dry-run/checkpoint projection with
no native writes; and (4) add duplicate-candidate tests, UI/source links,
configuration and rollback documentation. Acceptance requires Node 22
typecheck/lint/tests/build, browser coverage where the UI changes, and the
isolated official ngx fixture with restart. No model API, Qwen, production
endpoint or real document is permitted.

Before implementation agree on native cursor guarantees, supported API
versions, checkpoint persistence and duplicate keys. Treat lost visibility
as unknown until deletion is proven. Candidate grouping never merges records.
Policy, jurisdiction and delivery decisions gate their respective later work.

## Historical PR31 audit

This is a dated source/acceptance audit, not a release announcement. GitHub issues,
PRs and their exact checked commits remain the source of truth. Historical
validation records are not evidence for later heads.

### Integrated in main at this audit

Baseline: `25dba26e8316a8a94a08ebab1228c881f18c8716` (owner-approved PR31).
PR31 integrates the failed reference-projection measurement and corrected native
replay. Direct main run43728893796 passes99 root/3 Python/5 API/4 browser cases,
restart and3.4.1→3.4.2 upgrade. The original source/locks/results stay historical.
PR30 integrates persistent field-source generations; its direct main Learning
[run43690682976](https://github.com/BMWfan/paperless-ai/actions/runs/43690682976) passed.
PR30 final-head evidence covers92 root/3 Python/5 real API/4 browser cases,
restart and3.4.1→3.4.2 upgrade; no general model-accuracy claim follows.
PR25 integrates confirmed saving, PR28 the correction editor and PR29 optional
[Manual label hints](learned-field-hints.md). PR26/27 preserve negative diagnostic
and model results without activation. Direct main Learning runs
[43575629746](https://github.com/BMWfan/paperless-ai/actions/runs/43575629746) (PR29)
and [43570858372](https://github.com/BMWfan/paperless-ai/actions/runs/43570858372) (PR28)
passed. Automatic semantic extraction remains unqualified.

### Change under review at that time

The approved [automatic identifier-role experiment](automatic-identifier-roles.md)
enumerates current-text occurrences and predicts roles before resolving identifier
values. It replaces the withdrawn manual-selection plan; no user marking is
required. New data/gates were frozen before code. All180 original answers are archived;
B has0/10 correct IDs,12/2 wrong IDs/sources and21/27 protocol failures in
confirmation, so both gates fail. No production provider/writer/default/database
behavior is changed. This is not
project-wide completion or automatic activation.

The table below describes the integrated baseline. Earlier main runs
[43527747171](https://github.com/BMWfan/paperless-ai/actions/runs/43527747171) (PR27)
and [43378895338](https://github.com/BMWfan/paperless-ai/actions/runs/43378895338) (PR25)
remain historical evidence, as does the185607a audit below.

| Requirement | Delivered state | Evidence / limit |
| --- | --- | --- |
| Learn from corrections and confirmed assignments | Modes, persistent detection, review/history/revocation, compatible migration and bounded shared provider context | [Architecture](learning-engine-v2.md), [historical acceptance](learning-v2-acceptance.md); unknown external edits require review |
| Isolated development | Official ngx3.4.2, PostgreSQL, Redis, synthetic fixtures, compact Cloud helper and isolated CI | [Test guide](test-environment.md); production is never the test counterpart. Current local fresh vfs builds have hit the8GB limit; source-bound local runs and clean CI builds are distinct evidence. |
| Typed structured fields | Native definitions and common automatic writer; preservation, explicit manual clearing, currency/date validation | [Field contract](custom-fields-contract.md), merged PR14/21/22 |
| Native coexistence and provenance | Conservative unknown-source handling for implicit/overlapping native changes; ngx owns workflows | Merged PR19; [synergy analysis](paperless-ngx-synergies.md). No ngx source patch |
| Manual Custom-Field preview | Current/proposed/typed values, unverified excerpts, safe rendering and selection-response guards | Merged PR24; baseline preview does not write fields |
| Measured model/relevance quality | Disjoint data, archived answers, reproducible scoring/replay and rejected field-evidence hypothesis | Merged PR21/23; [protocol](learning-quality.md), [results](quality-results.md), [evidence limits](field-evidence.md). No arm qualifies for unattended extraction |
| Agent/release rules | Agentic Development Framework, approved feature branches, tests/review and explicit merge approvals | [AGENTS](../AGENTS.md), [Development guidance](AGENTIC-DEVELOPMENT.md); publication separately gated |

Earlier post-merge validation ran directly on185607a:
[Learning43294521484](https://github.com/BMWfan/paperless-ai/actions/runs/43294521484).
Its logs confirm49 root regressions,3 Python contracts,3 real API cases,2 browser
cases, restart and3.4.1→3.4.2 upgrade, with no skipped/failed test cases. Browser
artifact metadata is retained in the run. Earlier PR-specific replay/native
profiles remain separate source-linked evidence, not re-executed main-push jobs.

The GitHub integration audit checked workflow source, real job steps/logs and
artifact metadata. Default E2E uses deterministic provider fixtures and real ngx;
model reports distinguish wrong/missing fields from protocol success. The420
original answers are checksum-verified. This is traceable scenario evidence,
not a production-accuracy, full OCR/PDF or all-version qualification.

Known test-configuration limits: the existing CI lint command does not include
all newer Custom-Field modules (these are explicitly linted locally); image
version tags and apt installs do not make every build byte-identical. The test
pin is3.4.2, not an assertion of the globally latest upstream release.

### Confirmed saving and diagnostic work at that time

PR25 integrated explicit selected-field saving, fresh document/definition guards,
existing learning modes, unselected-value preservation and conservative uncertain
outcomes. [Contract](custom-field-preview.md). Head28080f4 had59 root/3 Python/
4 real API/3 browser cases, restart, upgrade and native-coexistence verification.
Owner-approved merge9f561e8 has the same tree. No migration or model change.

The approved `feat/section-evidence-diagnostic` M-plan remains diagnostic only.
[Results and frozen contract](section-evidence.md):10/10 positive confirmation
proposals retained but two wrong unmarked-attachment IDs accepted; old unheaded
data loses all coverage. The candidate is not qualified and is not activated.
Use its PR for exact current-head verification/review; PR26 was separately owner-approved and integrated. No production activation.
The approved [model qualification](extraction-model-qualification.md) now adds
a separate opt-in inference/replay profile integrated by PR27;
its270 real answers are now archived. B/C fail confirmation (wrong ID
acceptances remain and positive coverage declines); no production promotion.
PR27 records70 root regressions and350 native replay assignments from270 snapshots
on60 documents at its approved head884cdbe. Integration does not activate an arm;
future activation and publication remain separately gated.

### Remaining requirements at that time

- SPEC #20 and EPIC #12 remain open: semantic/document-section ownership is not
  established by a literal or label match. Old references, invented absent IDs
  and dates assigned to the wrong field remain real model errors.
- Controlled field saving is integrated through PR25. Existing learning-event
  review remains distinct from approval of a not-yet-applied proposal.
- ngx provides no compare-and-set PATCH. Preflight checks/local exclusion do not
  guarantee atomicity against external writers, including changes after the final
  read. No absolute loss-prevention guarantee is claimed.
- Fixed-label and selective-retrieval candidates stay unpromoted. Further model
  hypotheses require newly frozen qualification, positive coverage and explicit
  critical-error measurements, not only green transport tests.
- Optional full Python RAG and hosted-provider model quality have contract/protocol
  coverage, not a newly completed full-runtime accuracy qualification.
- Reusable Cloud-template settings, publishing, releases and production deployment
  retain their separate authorization boundaries. Historical template observations
  are not a fresh settings inspection.

There is no project-wide completion claim or implied publishing/access expansion.
