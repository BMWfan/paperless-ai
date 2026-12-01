# GPT-4.1-mini confirmation — 1 December 2026

Exactly one owner-approved run, EUR 0.10 maximum. This new measurement does
not recover or replace the missing November GPT-5.4-mini report.

- Run: https://github.com/BMWfan/paperless-ai/actions/runs/46591642032
- Source: `3c361dcd5c93fe9c156df110a702b9d97df4290a`
- Snapshot: `gpt-4.1-mini-2025-04-14`
- Protocol: `amount-scope-confirmation-gpt41-v1`
- Original report SHA-256: `836c546841ee7cdf869c44c57bc71ddd4dcbfac26fa701fe00679d1a3364b87f`
- Source JSON reconstructed from the validated job-log output and verified
  byte-for-byte against the workflow's report hash. The archive is committed
  here so Actions artifact expiry is no longer the sole evidence store.
- Offline CLI rerun against the exact source Git object reproduced
  `audit-result.json` completely, with expected exit 1. No inference in replay.

## Result

The report is internally valid and contains all eight cases, each with one
HTTP 200 attempt and reconciled usage. Six case values match the frozen
contract. Positive values: 3/4 correct, 1 wrong. Required omissions: 3/4
correct, 1 unexpected value. No unmeasured cases. Both measurement and audit
intentionally failed their all-eight-match gate; this is a measured negative
result, not a workflow infrastructure failure or a general accuracy claim.

| Case | Expected | Recorded normalized actual | Outcome |
| --- | --- | --- | --- |
| de-net-after-credit | EUR184.60 | EUR184.60 | correct value |
| en-current-after-attachment | EUR63.28 | 63.28 | wrong value under frozen currency-aware contract |
| de-paid-confirmation | absent | absent | correct omission |
| en-estimate-only | absent | absent | correct omission |
| de-receipt-in-annex | EUR236.80 | EUR236.80 | correct value |
| en-single-invoice-and-estimate | EUR72.49 | EUR72.49 | correct value |
| de-two-receipts | absent | absent | correct omission |
| en-ambiguous-currency | absent | 68.25 | unexpected value |

The first mismatch selects the correct numeric amount but its recorded
normalized value has no currency. Full raw provider responses are unavailable,
so the report alone cannot attribute that to the model versus intermediate
normalization. Do not repair the historical score by adding EUR after the fact.
The second case asks for 68.25 without specifying a currency; an old attached
receipt contains EUR93.16. The pipeline returns a bare 68.25 instead of
abstaining. The shared monetary normalizer accepts positive amounts without
an explicit currency; it neither proves the currency nor the document role.
The current report cannot support a claim that EUR was copied from the old
receipt, because the actual contains no EUR code.

## Usage and cost

Eight actual attempts; reported usage 7,765 input / 464 output tokens.
Conservative reservations total USD 0.0314892, below the shared USD 0.05 cap.
At the checked standard prices USD 0.40/1M input and USD 1.60/1M output,
reported-token cost is approximately **USD 0.0038484** before tax/conversion
or free-token credits. This is a calculation, not a retrieved billing entry.
No automatic second run, retry measurement, Azure or production access.

## Reproduce without a key

From the reviewed source plus the offline auditor:

```sh
node --import tsx scripts/audit-amount-report.mjs \
  docs/quality/gpt41-confirmation-2026-12-01/model-regression-report.json \
  --source-sha 3c361dcd5c93fe9c156df110a702b9d97df4290a --gpt41
```

Expected exit 1, integrity valid, six matches. The source commit and frozen
fixture Git objects must already exist locally; the auditor never fetches.
The diagnostic does not exercise a writer or qualify unattended extraction.

## Next bounded investigation, before any implementation

Keep these bytes and scores frozen. Reproduce the currency-free normalization
and preview/write contracts offline with existing synthetic values; distinguish
prompt/model output, typed normalization and native default-currency behavior.
Propose a separately reviewed field-aware currency/abstention fix only after
that comparison. Avoid globally rejecting existing currency-free monetary
values or changing user's field definitions without compatibility evidence.
Use stored answers for replay; any new inference needs separate authorization.
Issue #20 and EPIC #12 remain open for broader semantic quality.
