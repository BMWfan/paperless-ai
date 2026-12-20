# Agentic development in Paperless-AI

Use [AGENTS.md](../AGENTS.md) and the [reviewed framework instructions](../.github/copilot-instructions.md)
for Codex and Copilot. The [manifest](../.github/agentic-methodology-manifest.json)
identifies that instruction snapshot independently of the executable pilot.
No private access is needed for ordinary Node development, CI or production.

## Scope and evidence

Use the active GitHub issue and draft PR as the record. Check related work and
obtain agreement on the plan and branch. Use the framework
guidance to scope planning and review to risk. Document compatibility,
migration and rollback for changes that affect existing installations.
Keep existing specifications, confirmed learning, unknown-source review and
configuration compatibility intact.

Trace each acceptance criterion to a task, changed paths and positive and
negative checks. Diagnose failures and rerun after a correction. Stop repeated
attempts without progress. Record the exact revision, commands, results, CI
links, gaps and separate review findings. Keep blocked, skipped, failed and
passing checks distinct. Only the owner can authorize merge or publication.

Paperless-ngx owns documents, fields and workflow execution. Paperless-AI owns
learning, review and provider adapters. Verify boundary changes against the
pinned official ngx image with [isolated synthetic tests](test-environment.md).
Separate fixture results, live integration evidence and measured model quality.

## Handover

Use the framework Handover contract or its plain-text equivalent in the active
issue or draft PR. Include status, scope, approved decisions, branch and SHA,
completed tasks, evidence links, open items, risks, limitations and the next
testable action. Check the current head and approvals before resuming.
Keep context scoped. Record token savings only with comparable complete
counters, otherwise mark them unmeasured.

Propose reusable lessons with evidence and a tested prevention in the PR.
Verify approved lessons against current sources before reuse. No automatic
policy changes, local lesson database, hooks or agent dispatch. Never include
credentials, raw prompts, personal data or production documents.

## Optional framework check

For framework changes use Bash, Git, uv, Python 3.14.8 and access to the
approved build dependencies. Set FRAMEWORK_GIT_URL privately to the authorized
HTTPS clone URL with a Git credential helper, or a file:/// URL for a trusted
local Git clone. Verify its origin, pinned commit and object integrity with
git fsck before use. Do not embed credentials or use an untrusted source.
The build executes code from that source before installation checks run.

```bash
bash scripts/check-framework-pilot.sh
```

The [script](../scripts/check-framework-pilot.sh) pins the full Git revision,
distribution version and bundled security guidance digest. It installs into
a disposable environment and checks provenance, dependency absence, a missing
task list and its correction, an escaping symlink, incomplete and completed
evidence and handover serialization. A passing fixture grants no acceptance.

## Migration and rollback

For [#70](https://github.com/BMWfan/paperless-ai/issues/70), retain the reviewed
instructions from #74, replace the local specification procedure and empty
lesson store with the framework workflow, then verify the pilot and product
checks separately. The former local JSON validator, retrieval CLI, size categories and
specification template are retired. No local code, templates or lesson data
are imported into the central framework. Existing specifications require no conversion. No replacement
CLI, native integration or automated learning is enabled.

For updates, verify owner approval and upstream CI for the exact revision,
review the guidance and change the three pins together. Run the pilot on the
candidate and previous pin in separate environments. Record results in the PR.
To undo a pin update revert its commit. To restore the original process revert
the migration commit, which restores the local tools and their tests. No
application data migration or runtime rollback is needed.
