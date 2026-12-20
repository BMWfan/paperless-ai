# Private inventory and field review

This feature covers the private German household scope of #12, #20 and #44.
The dashboard uses the configured Paperless account's permissions. Anyone
with an application session can see documents available to that connection.
The snapshot belongs to the individual Paperless-AI user.

## Check the archive

1. Open **Document inventory → Metadata sync and private review**.
2. Optionally select distinct native fields. Use date fields for review and
   warranty dates, a boolean for holds or exceptions and a short text field
   for recorded signature status. Paperless-ngx remains the source of truth.
3. Choose **Preview changes**. Inspect the totals and open the linked
   originals. A candidate group has the same normalized title (case, NFC
   and whitespace), creation date, correspondent ID and document type ID.
   Missing grouping keys exclude a record. No file comparison or automatic
   merge takes place.
4. Choose **Sync metadata** to save. Changes to the connection, mappings
   or definitions require a rebuild preview and explicit replacement.
   A concurrent save invalidates the previous replacement preview.
   Close and reopen the panel to refresh definitions.
5. Use **Remove local snapshot** to forget the index and mappings for this
   account, including when the remote service is offline.

A document that disappears from view may have been deleted, moved to the
trash or restricted. We report it as unavailable and exclude it from the
next saved view. The document list alone cannot prove a deletion. When a
document reappears its metadata is loaded again. Changes do not confirm
learning, revoke corrections or update Paperless. Existing provenance and
unknown-source review remain authoritative.

## Review decisions

Dates are user-provided prompts for review in Europe/Berlin. No statutory
period is inferred. A hold takes precedence over a review date. A missing,
ambiguous or invalid hold requires checking the original. Check disputes,
tax documentation, warranties and other exceptions yourself. A warranty
date does not establish entitlement. No disposal, claims or notifications
are sent. Correct a source value in Paperless and sync again.

The signature field shows the recorded native text only. It does not prove
a signature or consent. No external provider is contacted. Documenso and
DocuSeal connections, recipient data, signing, reimport and cryptographic
validation are outside the approved local scope. Ambiguous values remain
unknown. Existing calendar and iCal entries distinguish confirmed contract
snapshots from AI suggestions. The existing one-day display alarm applies
to due dates, deadlines and expirations. Delivery depends on the subscriber.
No new scheduler or automatic calendar entry is created.

## API and checkpoints

- Session-only GET `/api/inventory/options` returns the current definition
  digest, available fields, compatible saved selection and rebuild flag.
- Same-origin POST `/api/inventory/reconcile` defaults to preview. Its
  body accepts `fields` (review, warranty, hold, signature IDs),
  `snapshotDigest`, `preview`, `rebuild` and `previewToken`.
  Rebuilding requires the token from the preview for that account, scope
  and previous revision. The save reads current data again.
- Same-origin POST `/api/inventory/forget` requires `{"confirm":true}`.
  API keys cannot use these endpoints.

For official 3.4.2 and 3.5.1 the client pages through
`/api/documents/?ordering=id&fields=id,modified` before and after each run.
It compares the per-document modification stamps instead of assuming a
globally ordered timestamp. Only new and changed records require expanded
metadata via `id__in` batches of 50. Custom fields are requested only for
mapped reviews. There are no content or file downloads. Each check reads
the entire visible ID list twice, limited to 10,000 visible records.
A source that fails to bump a modification timestamp can leave stale values.
Clear the snapshot to force a fresh read. This is a point-in-time comparison,
not an atomic remote snapshot or a background change feed.

Unstable pages, a changed source or definition set, and interrupted reads
leave the previous checkpoint intact. Retry the run from that checkpoint.
The local SQLite transaction replaces one user-scoped KV record, including
titles, IDs, timestamps, grouping hashes and selected field values. Protect
the database and backups like the source archive. No native credentials are
stored in that record. No schema migration is required.

## Strict monetary suggestions

In custom field settings enable **Require an explicit currency** for a
monetary field that represents the current payable amount. The optional
`processing.customFields[].requireExplicitCurrency` flag defaults to off.
Only a unique model value with a matching three-letter currency and amount
in one current-payment clause passes. This conservative German/English
heuristic can reject valid layouts or miss unfamiliar wording. Ambiguous
cases need manual review. Manual edits remain available. Unselected fields
retain their configured and native currency defaults.

The original live sample remains 7/8. Offline replay of the saved synthetic
answers with strict validation enabled for explicit-currency cases and
normal conversion for default-allowed cases produced 8/8 expected projections.
There was no additional model call or native write. This is a regression
check on fixed responses, not evidence of general extraction accuracy.

## Verification and rollback

Use Node 22 and the [isolated test guide](test-environment.md). The focused
suites are `test/integration/inventory-sync.test.ts` and
`test/processing/currency-evidence.test.ts`. The browser suite includes the
setup wizard before the dashboard. The native fixture checks selected fields,
restart and unchanged learning on both supported versions.

Back up the application database and configuration before adoption. To undo
the feature, remove snapshots in each account, disable strict currency checks
and revert the feature version. Restore a matching pre-change backup if needed.
No Paperless-ngx rollback or calendar data conversion is involved.
