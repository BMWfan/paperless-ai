import { createHash, createHmac, randomUUID } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  inventoryRoles,
  type InventoryItem,
  type InventoryReview,
  type InventoryRole,
  type InventorySelection,
} from '../../shared/inventory.js';
import type { Services } from '../http/app.js';
import { HttpProblem } from '../http/helpers.js';
import { requireSameOrigin } from '../http/origin.js';
import type { PaperlessClient } from '../paperless/client.js';
import type { PaperlessDocument } from '../paperless/types.js';
import { normalizeName } from '../paperless/metadata.js';
import { normalizeFieldValue } from '../learning/fields.js';
import { mappingDigest } from './contracts.js';

const id = z.number().int().positive().optional();
const body = z
  .object({
    previewToken: z.string().length(64).optional(),
    preview: z.boolean().default(true),
    rebuild: z.boolean().default(false),
    fields: z.object({ review: id, warranty: id, hold: id, signature: id }).strict().prefault({}),
    snapshotDigest: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();
type Row = Omit<InventoryItem, 'url'> & { group: string | null };
interface Index {
  fields: InventorySelection;
  revision: string;
  scope: string;
  at: string;
  rows: Row[];
}
const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const drift = () => new HttpProblem(409, 'Inventory changed or incomplete. Retry from the last successful checkpoint.');
const maxRows = 10_000;

// IDs are unique even when many documents share a modification timestamp.
// Reconcile visibility separately from loading changed metadata. Never fetch content.
async function manifest(client: PaperlessClient) {
  const versions = new Map<number, string>();
  let total: number | undefined;
  let last = 0;
  for (let page = 1; page <= maxRows + 1; page++) {
    const response = await client.searchDocuments({ page, pageSize: 250, ordering: 'id', fields: ['id', 'modified'] });
    total ??= response.count;
    if (
      !Number.isSafeInteger(total) ||
      total < 0 ||
      total !== response.count ||
      !Array.isArray(response.results) ||
      response.results.length > 250
    )
      throw drift();
    if (total > maxRows) throw new HttpProblem(413, 'Local inventory supports up to 10,000 visible documents.');
    for (const doc of response.results) {
      if (
        !Number.isSafeInteger(doc.id) ||
        doc.id <= last ||
        typeof doc.modified !== 'string' ||
        !Number.isFinite(Date.parse(doc.modified))
      )
        throw drift();
      versions.set(doc.id, doc.modified);
      last = doc.id;
    }
    if (!response.next && versions.size === total) return versions;
    if (!response.next || !response.results.length || versions.size >= total) throw drift();
  }
  throw drift();
}

function project(doc: PaperlessDocument, fields: InventorySelection): Row {
  if (typeof doc.title !== 'string' || !doc.modified || (Object.keys(fields).length && !Array.isArray(doc.custom_fields)))
    throw drift();
  const values: Row['values'] = {};
  for (const role of Object.keys(fields) as InventoryRole[]) {
    const matches = doc.custom_fields?.filter((f) => f.field === fields[role]) ?? [];
    const raw = matches.length === 1 ? matches[0].value : null;
    const type = inventoryRoles[role].type;
    let value: string | boolean | null = null;
    if (type === 'boolean' && typeof raw === 'boolean') value = raw;
    if (type === 'string' && typeof raw === 'string' && raw.trim() && raw.length <= 128) value = raw.trim();
    if (type === 'date' && typeof raw === 'string') {
      const normalized = normalizeFieldValue(raw, { id: fields[role]!, name: role, data_type: type });
      if (typeof normalized === 'string') value = normalized;
    }
    values[role] = value;
  }
  const title = normalizeName(doc.title);
  const group =
    title && doc.created && doc.correspondent && doc.document_type
      ? digest([title, doc.created, doc.correspondent, doc.document_type])
      : null;
  return { id: doc.id, modified: doc.modified, title: doc.title.slice(0, 512), group, values };
}

async function definitions(client: PaperlessClient, source: string) {
  const [types, fields] = await Promise.all([client.documentTypes(), client.customFields()]);
  return { token: mappingDigest(source, types, fields), fields };
}

function scopeDigest(source: string, token: string, fields: InventorySelection) {
  const roles = Object.keys(fields).sort() as InventoryRole[];
  return digest([source, token, roles.map((role) => [role, fields[role]])]);
}

export const inventoryRoutes =
  ({ ctx }: Services): FastifyPluginAsync =>
  async (fastify) => {
    const app = fastify.withTypeProvider<ZodTypeProvider>();
    const running = new Set<number>();
    app.post(
      '/api/inventory/forget',
      {
        config: { auth: 'session' },
        schema: {
          body: z.object({ confirm: z.literal(true) }).strict(),
        },
      },
      async (req) => {
        requireSameOrigin(req);
        if (req.principal?.kind !== 'user') throw new HttpProblem(403, 'Session required');
        if (running.has(req.principal.userId)) throw new HttpProblem(409, 'Wait for the inventory check to finish');
        ctx.repos.kv.delete('inventory.v1.' + req.principal.userId);
        return { cleared: true };
      },
    );

    app.get('/api/inventory/options', { config: { auth: 'session' } }, async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      if (req.principal?.kind !== 'user') throw new HttpProblem(403, 'Session required');
      const client = ctx.paperless();
      const { url, token } = ctx.cfg.paperless;
      const source = createHmac('sha256', ctx.cfg.security.jwtSecret)
        .update(JSON.stringify([url, token]))
        .digest('hex');
      const defs = await definitions(client, url);
      if (client !== ctx.paperless()) throw drift();
      const saved = ctx.repos.kv.get<Index>('inventory.v1.' + req.principal.userId);
      const matches = saved && saved.scope === scopeDigest(source, defs.token, saved.fields);
      return {
        fields: defs.fields.map(({ id, name, data_type }) => ({ id, name, data_type })),
        snapshotDigest: defs.token,
        selection: matches ? saved.fields : {},
        rebuild: !!saved && !matches,
      };
    });

    app.post(
      '/api/inventory/reconcile',
      { config: { auth: 'session' }, schema: { body } },
      async (req, reply): Promise<InventoryReview> => {
        requireSameOrigin(req);
        reply.header('Cache-Control', 'no-store');
        if (req.principal?.kind !== 'user') throw new HttpProblem(403, 'Session required');
        const user = req.principal.userId;
        if (running.has(user)) throw new HttpProblem(409, 'Inventory check already running');
        running.add(user);
        try {
          const { fields, rebuild, preview, snapshotDigest } = req.body;
          const client = ctx.paperless();
          const { url, token } = ctx.cfg.paperless;
          const source = createHmac('sha256', ctx.cfg.security.jwtSecret)
            .update(JSON.stringify([url, token]))
            .digest('hex');
          const key = 'inventory.v1.' + user;
          const saved = ctx.repos.kv.get<Index>(key);
          const defs = await definitions(client, url);
          const roles = Object.keys(fields).sort() as InventoryRole[];
          if ((roles.length || snapshotDigest !== undefined) && snapshotDigest !== defs.token)
            throw new HttpProblem(409, 'Refresh the field mappings');
          if (
            new Set(Object.values(fields)).size !== roles.length ||
            roles.some((role) => !defs.fields.some((f) => f.id === fields[role] && f.data_type === inventoryRoles[role].type))
          ) {
            throw new HttpProblem(400, 'Choose a distinct compatible field for each role');
          }
          const scope = scopeDigest(source, defs.token, fields);
          if (saved && saved.scope !== scope && !rebuild)
            throw new HttpProblem(409, 'Source, definitions or mappings changed. Preview a rebuild first.');
          const previewToken = createHmac('sha256', ctx.cfg.security.jwtSecret)
            .update(JSON.stringify([user, scope, saved?.revision ?? null]))
            .digest('hex');
          if (rebuild && !preview && req.body.previewToken !== previewToken) {
            throw new HttpProblem(409, 'Preview this rebuild again before replacing the local snapshot.');
          }
          const previous = new Map((rebuild ? [] : (saved?.rows ?? [])).map((row) => [row.id, row]));
          const versions = await manifest(client);
          const rows = new Map<number, Row>();
          const pending: number[] = [];
          let added = 0;
          for (const [id, modified] of versions) {
            const old = previous.get(id);
            if (!old) added++;
            if (old?.modified === modified) rows.set(id, old);
            else pending.push(id);
          }
          const projection = ['id', 'modified', 'title', 'created', 'correspondent', 'document_type'];
          if (roles.length) projection.push('custom_fields');
          for (let start = 0; start < pending.length; start += 50) {
            const ids = pending.slice(start, start + 50);
            const page = await client.searchDocuments({
              ordering: 'id',
              pageSize: ids.length,
              fields: projection,
              filters: { id__in: ids.join(',') },
            });
            if (page.count !== ids.length || page.next || page.results.length !== ids.length) throw drift();
            for (const [i, doc] of page.results.entries()) {
              if (doc.id !== ids[i] || doc.modified !== versions.get(doc.id)) throw drift();
              rows.set(doc.id, project(doc, fields));
            }
          }
          const latest = await manifest(client);
          if (
            versions.size !== latest.size ||
            [...versions].some(([id, stamp]) => latest.get(id) !== stamp) ||
            (await definitions(client, url)).token !== defs.token ||
            client !== ctx.paperless()
          )
            throw drift();

          const at = new Date().toISOString();
          const groups = new Map<string, InventoryItem[]>();
          const reviews: InventoryItem[] = [];
          for (const id of versions.keys()) {
            const { group, ...row } = rows.get(id)!;
            const item = { ...row, url: ctx.documentLink(id) };
            if (group) {
              if (!groups.has(group)) groups.set(group, []);
              groups.get(group)!.push(item);
            }
            if (roles.length) reviews.push(item);
          }
          if (!preview) {
            ctx.db
              .transaction(() => {
                if (ctx.repos.kv.get<Index>(key)?.revision !== saved?.revision) throw drift();
                ctx.repos.kv.set(key, { fields, revision: randomUUID(), scope, at, rows: [...rows.values()] });
              })
              .immediate();
          }
          return {
            at,
            preview,
            previewToken: preview && rebuild ? previewToken : undefined,
            rebuilt: rebuild,
            total: rows.size,
            added,
            changed: pending.length - added,
            unavailable: [...previous.keys()].filter((id) => !versions.has(id)).length,
            duplicates: [...groups.values()].filter((group) => group.length > 1),
            reviews,
          };
        } finally {
          running.delete(user);
        }
      },
    );
  };
