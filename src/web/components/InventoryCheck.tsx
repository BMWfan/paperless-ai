import { useState } from 'react';
import {
  inventoryRoles,
  type InventoryItem,
  type InventoryOptions,
  type InventoryReview,
  type InventoryRole,
  type InventorySelection,
} from '@shared/inventory';
import { get, post, errorMessage } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { Alert, Button, Select } from './ui';

function Source({ item }: { item: InventoryItem }) {
  return (
    <a className="break-words underline" href={item.url} target="_blank" rel="noreferrer">
      #{item.id} {item.title}
    </a>
  );
}

function RecordReview({ item }: { item: InventoryItem }) {
  const { review, warranty, hold, signature } = item.values;
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  return (
    <li className="space-y-1 py-2">
      <Source item={item} />
      {hold === true && <p className="font-semibold">Hold recorded · keep this document</p>}
      {review !== undefined && (
        <p>
          Private review · {review || 'Date unknown'} ·{' '}
          {hold === true
            ? 'On hold'
            : hold !== false
              ? 'Check for holds or exceptions first'
              : typeof review === 'string' && review <= today
                ? 'Review now'
                : 'Keep pending review'}
        </p>
      )}
      {warranty !== undefined && (
        <p>
          Warranty review · {warranty || 'Date unknown'} {typeof warranty === 'string' && warranty <= today && '· Check terms'}
        </p>
      )}
      {signature !== undefined && (
        <p className="break-words">Recorded status · {signature || 'Unknown'} · signature not verified</p>
      )}
    </li>
  );
}

function CheckForm({ options }: { options: InventoryOptions }) {
  const [fields, setFields] = useState<InventorySelection>(options.selection);
  const [result, setResult] = useState<InventoryReview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(20);
  const [reset, setReset] = useState(options.rebuild);
  const roles = Object.keys(inventoryRoles) as InventoryRole[];
  const [saved, setSaved] = useState(options.selection);
  const rebuild = reset || roles.some((role) => fields[role] !== saved[role]);
  async function check(preview: boolean) {
    setBusy(true);
    setError('');
    setResult(undefined);
    setLimit(20);
    try {
      const data = await post<InventoryReview>('/api/inventory/reconcile', {
        preview,
        previewToken: result?.previewToken,
        rebuild,
        fields,
        snapshotDigest: options.snapshotDigest,
      });
      setResult(data);
      if (!preview) {
        setSaved(fields);
        setReset(false);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <p>
        Check changed metadata and possible duplicates. Saving keeps a local snapshot for your account. No document is changed.
      </p>
      <p>
        Private use in Germany · choose optional Paperless fields. Dates are review prompts only. Check the original and any legal
        holds. No legal deadlines, deletion or provider requests.
      </p>
      <fieldset disabled={busy} className="grid gap-2 sm:grid-cols-2">
        {roles.map((role) => (
          <label key={role}>
            {inventoryRoles[role].label}
            <Select
              value={fields[role] ?? ''}
              onChange={(e) => {
                setResult(undefined);
                setError('');
                setFields({ ...fields, [role]: e.target.value ? Number(e.target.value) : undefined });
              }}
            >
              <option value="">Not mapped</option>
              {options.fields
                .filter((f) => f.data_type === inventoryRoles[role].type)
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
            </Select>
          </label>
        ))}
      </fieldset>
      {rebuild && <p>Changed source or mappings. Preview before replacing your local snapshot.</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void check(true)}>
          Preview changes
        </Button>
        <Button disabled={busy || (rebuild && !result?.preview)} onClick={() => void check(false)}>
          {rebuild ? 'Replace local snapshot' : 'Sync metadata'}
        </Button>
      </div>
      {busy && <p role="status">Checking Paperless metadata…</p>}
      {error && <Alert tone="danger">{error} Close and reopen to reload definitions.</Alert>}
      {result && (
        <div className="space-y-2">
          <p role="status">
            {result.preview ? 'Preview only' : 'Snapshot saved'} · {new Date(result.at).toLocaleString()} · {result.total} visible
            · {result.added} new · {result.changed} changed · {result.unavailable} no longer visible
          </p>
          {result.unavailable > 0 && <p>Visibility can change with permissions. Deletion is unconfirmed.</p>}
          <h3 className="font-semibold">Possible duplicates ({result.duplicates.length})</h3>
          <p>Same normalized title, date, correspondent and type. Review the originals before deciding.</p>
          {result.duplicates.slice(0, limit).map((group) => (
            <ul className="rounded border border-border p-2" key={group[0].id}>
              {group.map((item) => (
                <li key={item.id}>
                  <Source item={item} />
                </li>
              ))}
            </ul>
          ))}
          {!!result.reviews.length && (
            <>
              <h3 className="font-semibold">Private review · native metadata</h3>
              <ul className="divide-y divide-border">
                {result.reviews.slice(0, limit).map((item) => (
                  <RecordReview item={item} key={item.id} />
                ))}
              </ul>
            </>
          )}
          {Math.max(result.duplicates.length, result.reviews.length) > limit && (
            <Button onClick={() => setLimit(limit + 20)}>Show more</Button>
          )}
        </div>
      )}
    </div>
  );
}

function Options() {
  const options = useAsync((signal) => get<InventoryOptions>('/api/inventory/options', signal));
  const [reset, setReset] = useState(0);
  const [notice, setNotice] = useState('');
  async function forget() {
    if (
      !window.confirm(
        'Remove this account’s local inventory snapshot and mappings? Paperless documents and learning will be kept.',
      )
    )
      return;
    try {
      await post('/api/inventory/forget', { confirm: true });
      setNotice('Local snapshot removed.');
      setReset((previous) => previous + 1);
      await options.reload();
    } catch (e) {
      setNotice(errorMessage(e));
    }
  }
  return (
    <>
      {options.loading ? (
        <p role="status">Loading fields…</p>
      ) : options.error ? (
        <Alert tone="danger">{options.error}</Alert>
      ) : (
        options.data && <CheckForm key={reset} options={options.data} />
      )}
      <Button size="sm" variant="ghost" onClick={() => void forget()}>
        Remove local snapshot
      </Button>
      {notice && <p role="status">{notice}</p>}
    </>
  );
}

export function InventoryCheck() {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="space-y-3 border-t border-border pt-3 text-sm">
      <summary className="cursor-pointer font-medium">Metadata sync and private review</summary>
      {open && <Options />}
    </details>
  );
}
