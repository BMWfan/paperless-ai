import { useState } from 'react';
import { CONTRACT_LABELS, type ContractCalendarPreview, type ContractDateRole } from '@shared/contracts';
import { get, post, errorMessage } from '../lib/api';
import { Alert, Button } from '../components/ui';

export function ContractDates({ documentId }: { documentId: number }) {
  const [open, setOpen] = useState(false), [data, setData] = useState<ContractCalendarPreview | null>(null);
  const [chosen, setChosen] = useState<ContractDateRole[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState(false);
  async function load() {
    setOpen(true); setBusy(true); setError(''); setChosen([]); setData(null); setSaved(false);
    try { setData(await get<ContractCalendarPreview>(`/api/contracts/${documentId}/calendar-preview`)); }
    catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  async function confirm() {
    if (!data || !chosen.length || busy || error) return;
    setBusy(true); setError('');
    try {
      await post(`/api/contracts/${documentId}/calendar-confirm`, { entries: data.dates.filter(d => chosen.includes(d.role)).map(d => ({ role: d.role, snapshotDigest: d.snapshotDigest })) });
      setChosen([]); setData(null);
      // Read back the current slots; never automatically retry a write.
      setData(await get<ContractCalendarPreview>(`/api/contracts/${documentId}/calendar-preview`)); setSaved(true);
    } catch (e) { setChosen([]); setError(`${errorMessage(e)}. Reload dates to check the current confirmation before trying again.`); }
    finally { setBusy(false); }
  }
  if (!open) return <Button onClick={() => void load()}>Review calendar dates</Button>;
  return <section aria-label="Contract calendar confirmation" className="space-y-3 border-t pt-3">
    <p>Confirm only dates you have checked in the source. Selected dates enter the existing calendar and its private iCal subscription, including its existing reminder behavior. Anyone holding that subscription link can see them.</p>
    <p className="text-sm text-muted">No legal deadline is calculated. Native changes are not automatically monitored; the last confirmed snapshot stays until you explicitly replace it. Hidden entries stay hidden.</p>
    {busy && <p role="status">Loading or confirming dates…</p>}
    {data?.dates.map(d => <div key={d.role}>
      <label className="flex items-center gap-2"><input type="checkbox" aria-label={`Confirm ${CONTRACT_LABELS[d.role]}`} checked={chosen.includes(d.role)} disabled={busy || !!error || d.state !== 'value' || (!!d.confirmed && !d.confirmed.changed)} onChange={e => setChosen(previous => e.target.checked ? [...previous, d.role] : previous.filter(r => r !== d.role))} />
        {CONTRACT_LABELS[d.role]} · {d.fieldName ?? 'Not mapped'} · {d.state === 'value' ? d.date : `Unavailable (${d.state})`}
      </label>
      {d.confirmed && <p className="text-sm text-muted">Last confirmed: {d.confirmed.date} · {d.confirmed.changed ? 'Source or mapping changed — review again' : 'Matches current preview'}{d.confirmed.dismissed && ' · Hidden in calendar'}</p>}
    </div>)}
    {error && <Alert tone="danger">{error}</Alert>}
    {saved && <Alert>Selected contract dates confirmed in the existing calendar.</Alert>}
    <div className="flex flex-wrap gap-2"><Button disabled={busy || !chosen.length || !!error} onClick={() => void confirm()}>Confirm selected calendar dates</Button><Button disabled={busy} onClick={() => void load()}>Reload dates</Button><Button disabled={busy} onClick={() => { setOpen(false); setData(null); setChosen([]); setError(''); }}>Close dates</Button></div>
  </section>;
}
