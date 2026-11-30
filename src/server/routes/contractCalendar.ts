/** Explicit local calendar confirmation only; no native writer or model dependency. */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Services } from '../http/app.js';
import { HttpProblem } from '../http/helpers.js';
import { requireSameOrigin } from '../http/origin.js';
import { contractCell } from './contracts.js';
import { CONTRACT_DATE_ROLES, CONTRACT_LABELS, type ContractCalendarPreview } from '../../shared/contracts.js';
import type { EventKind } from '../../shared/api.js';

const params = z.object({ id: z.coerce.number().int().positive() });
const entry = z.object({ role: z.enum(CONTRACT_DATE_ROLES), snapshotDigest: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const body = z.object({ entries: z.array(entry).min(1).max(3).refine(e => new Set(e.map(x => x.role)).size === e.length, 'Duplicate roles') }).strict();
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
function nativeSnapshotOf(snapshot: string | null): string | null {
  try { const value = JSON.parse(snapshot ?? 'null'); return typeof value?.native === 'string' ? value.native : null; }
  catch { return null; }
}

export const contractCalendarRoutes = ({ ctx }: Services): FastifyPluginAsync => async fastify => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  async function preview(documentId: number) {
    if (!ctx.cfg.processing.functions.events) throw new HttpProblem(409, 'The calendar is switched off');
    const config = ctx.cfg.contracts, source = ctx.cfg.paperless.url, client = ctx.paperless();
    if (!config.documentTypes.length || config.sourceUrl !== source) throw new HttpProblem(409, 'Save current contract mappings first');
    const [types, definitions, page] = await Promise.all([client.documentTypes(), client.customFields(), client.searchDocuments({
      page: 1, pageSize: 2, fields: ['id', 'title', 'document_type', 'custom_fields'], filters: { id__in: String(documentId) },
    })]);
    if (client !== ctx.paperless() || JSON.stringify(config) !== JSON.stringify(ctx.cfg.contracts) || !ctx.cfg.processing.functions.events) throw new HttpProblem(409, 'Configuration changed; refresh preview');
    if (config.documentTypes.some(t => !types.some(current => current.id === t.id && current.name === t.name))) throw new HttpProblem(409, 'Document type definitions changed');
    if (!Array.isArray(page.results)) throw new HttpProblem(502, 'Invalid native document response');
    if (page.count === 0 && page.results.length === 0) throw new HttpProblem(404, 'Contract unavailable');
    const doc = page.results[0];
    if (page.count !== 1 || page.results.length !== 1 || doc?.id !== documentId || typeof doc.title !== 'string') throw new HttpProblem(502, 'Invalid native document response');
    if (!config.documentTypes.some(t => t.id === doc.document_type)) throw new HttpProblem(404, 'Document is outside configured contract types');
    const existing = ctx.repos.calendar.contractDates(source, documentId);
    const dates = CONTRACT_DATE_ROLES.map(role => {
      const field = contractCell(role, config, definitions, doc);
      const nativeSnapshot = JSON.stringify({ source, documentId, title: doc.title, documentType: doc.document_type, config, role, binding: config.fields[role], date: field.state === 'value' ? field.value : null });
      const prior = existing.find(e => e.origin === 'contract-confirmed' && e.document_id === documentId && e.contract_role === role);
      const priorSnapshot = prior?.confirmation_snapshot ?? null;
      const snapshot = JSON.stringify({ native: nativeSnapshot, previous: priorSnapshot ? hash(priorSnapshot) : null });
      return { role, state: field.state, date: field.value, fieldName: config.fields[role]?.name ?? null, snapshotDigest: hash(snapshot), snapshot, nativeSnapshot, priorSnapshot,
        confirmed: prior ? { id: prior.id, date: prior.date, dismissed: prior.dismissed_at !== null, changed: nativeSnapshotOf(priorSnapshot) !== nativeSnapshot, confirmedAt: prior.confirmed_at } : null };
    });
    return { documentId, title: doc.title, source, dates };
  }
  const publicPreview = (p: Awaited<ReturnType<typeof preview>>): ContractCalendarPreview => ({ documentId: p.documentId, title: p.title, dates: p.dates.map(({ role, state, date, fieldName, snapshotDigest, confirmed }) => ({ role, state, date, fieldName, snapshotDigest, confirmed })) });
  app.get('/api/contracts/:id/calendar-preview', { config: { auth: 'session' }, schema: { params } }, async req => publicPreview(await preview(req.params.id)));
  app.post('/api/contracts/:id/calendar-confirm', { config: { auth: 'session' }, schema: { params, body } }, async req => {
    requireSameOrigin(req);
    const p = await preview(req.params.id);
    const entries = req.body.entries.map(selected => {
      const current = p.dates.find(d => d.role === selected.role)!;
      const sameNative = nativeSnapshotOf(current.priorSnapshot) === current.nativeSnapshot;
      const retry = sameNative && current.priorSnapshot !== null && hash(current.priorSnapshot) === selected.snapshotDigest;
      if (current.state !== 'value' || !current.date || (current.snapshotDigest !== selected.snapshotDigest && !retry)) throw new HttpProblem(409, 'Contract date or prior confirmation changed; refresh preview');
      const kind: EventKind = selected.role === 'cancelBy' ? 'deadline' : selected.role === 'end' ? 'expiry' : 'other';
      return { role: selected.role, date: current.date, title: `${CONTRACT_LABELS[selected.role]}: ${p.title}`.slice(0, 500), kind, snapshot: sameNative ? current.priorSnapshot! : current.snapshot };
    });
    // No awaits after the final source check: synchronous SQLite transaction.
    const events = ctx.repos.calendar.confirmContracts(p.source, p.documentId, p.title, entries, `user:${req.principal?.kind === 'user' ? req.principal.userId : 'unknown'}`);
    return { events: events.map(e => ({ id: e.id, role: e.contract_role, date: e.date, dismissed: e.dismissed_at !== null })) };
  });
};
