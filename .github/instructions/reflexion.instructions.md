---
applyTo: ".github/reflexion/**"
---

Follow [AGENTS.md](../../AGENTS.md) and the [Reflexion workflow](../SDD-LIGHT.md#reflexion-spec-36-pilot).

When changing the Reflexion validator or lesson store, run
`python3 .github/reflexion/engine.py validate` and the focused Reflexion tests
from the workflow before reporting completion.

When the current session has an authorized, preconfigured private fixture
producer, use it for the optional framework check. Pipe its synthetic UTF-8
lesson JSON into `python3 .github/reflexion/engine.py validate --stdin` with
pipeline failure propagation. Reuse valid evidence while those inputs and the
validator are unchanged.

If the private producer is unavailable, run the repository-local validator and
report the optional check as blocked. Keep private installation details,
credentials and fixture contents out of GitHub output. Never use live or
production data for this check.
