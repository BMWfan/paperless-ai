# Private contract metadata overview — SPEC #44

Open **Contracts → Configure mappings** in an authenticated browser session. Select the native document types representing contracts and optionally map contract number, party, start date, end date and cancellation date. Number/party accept `string` or `longtext`; dates require native `date` fields. Each role must use a distinct field. Save only changes Paperless-AI's local configuration.

This is a private archive overview, not a legal retention or cancellation calculator. Dates are existing native values, not computed advice. Existing metadata has unknown authorship: it is not automatically considered a human confirmation or learning evidence. Viewing the overview triggers no extraction, model request, document PATCH, learning write, notification or calendar event. With the existing calendar enabled, a separate explicit confirmation can create local calendar entries as described below.

## Data and API contract

All endpoints require a browser session; an API key is insufficient:

- `GET /api/contracts/settings`: current local mapping, visible native document types/custom-field definitions, and a SHA-256 definition snapshot.
- `PUT /api/contracts/settings`: `{snapshotDigest, documentTypeIds, fields: {number, party, start, end, cancelBy}}`; field values are positive native IDs or null. Missing fields default to null. A stale definition snapshot returns 409. Invalid/duplicate role assignments return 400; cross-origin changes return 403.
- `GET /api/contracts?page=1`: one native-filtered page of at most 25 documents, ordered by ID. Projection contains only ID, title, document type and custom fields. There is no content fetch, per-document request or full archive synchronization.

The optional `contracts` configuration defaults to no selected types and no mapped fields. Disabled list requests do not access Paperless-ngx. Native IDs, names, field types and the Paperless source URL are saved as a mapping snapshot. Changing the source or document-type definition disables the overview until mappings are saved again. Changed/deleted field definitions, duplicate assignments and invalid values are displayed as unknown; absent values and unmapped roles remain distinct. Text is rendered as text and capped at 1,000 characters with an explicit truncation label; open the source for the complete value. Dates use the shared native-field validator, including leap-day validation.

Only metadata visible to the configured Paperless connection is included. Native permission restrictions still apply. Metadata fetch failures are errors, not a zero-contract count. Connection/mapping changes during a read return 409 rather than combining different configurations. Pagination reflects live native data and is not an archive snapshot.

## Migration, disabling and rollback

The original read-only overview requires no database migration. Explicit calendar confirmation adds application database migration 11; no model/provider change is required. Older configuration files receive disabled defaults. Save an empty document-type selection to disable the feature and clear mappings; the API supports this even while native metadata is unavailable. Back up the configuration and complete SQLite database consistently before upgrading; test their restoration, following the existing upgrade runbook. Stop the app or use SQLite backup rather than copying a live WAL database file alone. No native values need undoing because this feature writes none. **Do not run the previous application against the migrated database:** its unscoped calendar replacement could delete confirmed contract entries. Rollback restores the pre-migration database/configuration backup and previous image. Confirmations created after that backup will not exist in the restored backup.

## Explicit calendar confirmation

Enable the existing **Appointments & deadlines** feature in Settings. Open **Review calendar dates** for a contract. Check the native source, select individual valid start/end/cancel-by values, then press **Confirm selected calendar dates**. Nothing is selected automatically. This confirms a calendar snapshot, not the document metadata's authorship and not a learning example. It does not calculate legal notice periods.

The accepted date becomes a local all-day entry in the existing calendar and private iCal feed. Anyone holding that existing subscription URL can see it. Existing deadline/expiry alarms may be included; calendar clients can ignore subscription alarms. There is no new notification service or scheduler. Use Calendar → Hide/Show again to control visibility. Confirming again never implicitly restores a hidden entry.

The last confirmed date remains stable across AI rescans. Reopen the preview to compare it with freshly read native fields; changed/invalid/deleted/remapped fields are shown and are not silently applied. Explicitly confirming a replacement preserves the entry's ID/iCal UID and hidden status. Native edits are **not automatically monitored**. Calendar/feed labels therefore describe a confirmed snapshot, not guaranteed current native data. Changing the Paperless source URL excludes its old contract confirmations from the active calendar/feed; it does not delete them. Disabling mappings or the feature does not erase accepted snapshots; hide them explicitly when required.

Additional session-only API:

- `GET /api/contracts/:id/calendar-preview`: bounded ID-filtered metadata read, current date roles, existing confirmation/changed status and per-role snapshot digests bound to the prior local confirmation as well as native metadata. Calendar off or disconnected/stale type mappings: 409; document unavailable/outside scope: 404. No content/model request.
- `POST /api/contracts/:id/calendar-confirm`: `{entries: [{role: "end", snapshotDigest: "<preview digest>"}]}`; 1–3 unique date roles. No client-supplied dates/titles or native writes. Fresh source/mapping/definition/value validation precedes one synchronous local transaction. Stale/invalid selection: 409, invalid body: 400, API key/cross-origin: 403. All selected dates succeed together or none do. Repeating the same confirmation is idempotent and preserves ID, confirmation time and hidden status. A native A→B→A change cannot revive an old request after a newer local acceptance; refresh the preview instead.

After an ambiguous network result, reload the preview to inspect the current confirmation before another action; the browser never automatically retries a write. There is no distributed transaction with Paperless-ngx: confirmation reflects the last observed native state, which can change afterward. Per-entry audit metadata stores the latest accepted source/binding/value snapshot, actor and confirmation time; it is not a full revision history. The existing AI calendar response shape is unchanged; confirmed entries add `origin`, `sourceRole` and `confirmedAt`.

Migration 11 labels historical records as AI-origin without changing IDs/dismissals/scan markers and adds a unique source/document/role slot for explicit confirmations. AI replacement only touches AI-origin rows. Confirming a contract date never marks the document as AI-scanned.

## Verification

`test/integration/contracts.test.ts` covers session-only access, disabled/no-call behavior, native pagination/projection, persistence, invalid/missing/duplicate values, stale definitions, source changes, cross-origin rejection and native failures. `e2e/app.spec.ts` configures mappings in the browser and checks literal markup rendering. `tests/v4/native.mjs` creates synthetic native contract metadata, verifies filtering and typed values against unchanged official Paperless-ngx, and checks persistence after application restart. `test/integration/contract-calendar.test.ts` adds explicit selection, stale/conflicting fields, duplicate requests, API/session boundaries, native errors and the real processing-engine path with deterministic responses. `test/calendar/contract-migration.test.ts` checks old rows, transaction/migration failure rollback and a consistent SQLite backup restoration. Browser/native suites additionally confirm calendar dates and iCal, and native restart retains the accepted snapshot. These are fixture/compatibility checks, not measurements of model extraction accuracy.

Run with Node 22: `npm run typecheck`, `npm run lint`, `npm test -- --maxWorkers=1`, `npm run build`, `npm run test:e2e`. For the isolated official-ngx matrix and storage precautions, follow [test-environment.md](test-environment.md). Never use production documents or credentials. Exact commit/check evidence belongs in the draft PR; no historical report is rewritten for this change.
