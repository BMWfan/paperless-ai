import BetterSqlite3 from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { migrate } from '../../src/server/db/database.js';
import { CalendarRepo } from '../../src/server/db/calendarRepo.js';

function priorDatabase() {
  const db = new BetterSqlite3(':memory:');
  db.exec(`CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, name TEXT, applied_at INTEGER NOT NULL);
    CREATE TABLE calendar_events(id INTEGER PRIMARY KEY, document_id INTEGER NOT NULL, document_title TEXT, title TEXT NOT NULL, date TEXT NOT NULL, time TEXT, kind TEXT NOT NULL DEFAULT 'other', dismissed_at INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE calendar_scans(document_id INTEGER PRIMARY KEY, scanned_at INTEGER NOT NULL, events INTEGER NOT NULL DEFAULT 0, error TEXT);
    INSERT INTO calendar_events VALUES(41, 1, 'Existing', 'Active', '2032-01-01', NULL, 'other', NULL, 1);
    INSERT INTO calendar_events VALUES(42, 1, 'Existing', 'Hidden', '2032-02-01', NULL, 'other', 9, 1);
    INSERT INTO calendar_scans VALUES(1, 7, 2, NULL);`);
  for (let version = 1; version <= 10; version++) db.prepare('INSERT INTO schema_migrations VALUES (?, ?, 1)').run(version, 'prior fixture');
  return db;
}
describe('Contract calendar migration and transactions', () => {
  it('preserves historical IDs, dismissals and scan markers; upgrades once and retains stable confirmed rows through scans', () => {
    const db = priorDatabase();
    try {
      migrate(db); migrate(db); const repo = new CalendarRepo(db);
      expect(repo.get(41)).toMatchObject({ id: 41, origin: 'ai', dismissed_at: null });
      expect(repo.get(42)).toMatchObject({ id: 42, origin: 'ai', dismissed_at: 9 });
      expect(db.prepare('SELECT * FROM calendar_scans').get()).toEqual({ document_id: 1, scanned_at: 7, events: 2, error: null });
      const entry = { role: 'end', date: '2032-02-29', title: 'Contract end', kind: 'expiry' as const, snapshot: 'original' };
      const [confirmed] = repo.confirmContracts('http://synthetic', 1, 'Original', [entry], 'user:1');
      repo.replaceForDocument(1, 'AI changed', []);
      expect(repo.get(confirmed.id)).toEqual(confirmed); expect(repo.get(42)?.dismissed_at).toBe(9);
      expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
    } finally { db.close(); }
  });
  it('restores a consistent pre-migration SQLite backup without retaining post-backup confirmations', () => {
    const db = priorDatabase();
    const backup = db.serialize();
    try {
      migrate(db);
      new CalendarRepo(db).confirmContracts('http://synthetic', 1, 'Contract', [{ role: 'end', date: '2032-02-29', title: 'End', kind: 'expiry', snapshot: 'new' }], 'user:1');
      const restored = new BetterSqlite3(backup);
      try {
        expect(restored.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
        expect(restored.prepare('SELECT id, dismissed_at FROM calendar_events ORDER BY id').all()).toEqual([{ id: 41, dismissed_at: null }, { id: 42, dismissed_at: 9 }]);
        expect(restored.prepare('SELECT MAX(version) AS version FROM schema_migrations').get()).toEqual({ version: 10 });
      } finally { restored.close(); }
    } finally { db.close(); }
  });
  it('rolls a failing migration back without leaving partial columns or claiming version 11', () => {
    const db = priorDatabase();
    try {
      db.exec('ALTER TABLE calendar_events ADD COLUMN confirmed_at INTEGER');
      expect(() => migrate(db)).toThrow();
      const columns = (db.prepare('PRAGMA table_info(calendar_events)').all() as {name: string}[]).map(c => c.name);
      expect(columns).not.toContain('origin'); expect(columns).not.toContain('contract_source');
      expect(db.prepare('SELECT version FROM schema_migrations WHERE version = 11').get()).toBeUndefined();
      expect(db.prepare('SELECT dismissed_at FROM calendar_events WHERE id = 42').get()).toEqual({ dismissed_at: 9 });
    } finally { db.close(); }
  });
  it('rolls all selected confirmations back when a later insert fails', () => {
    const db = priorDatabase();
    try {
      migrate(db); const repo = new CalendarRepo(db);
      db.exec("CREATE TRIGGER fail_confirmation BEFORE INSERT ON calendar_events WHEN NEW.contract_role = 'cancelBy' BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
      const entry = { role: 'end', date: '2032-02-29', title: 'End', kind: 'expiry' as const, snapshot: 'snapshot' };
      expect(() => repo.confirmContracts('http://synthetic', 1, 'Contract', [entry, { ...entry, role: 'cancelBy' }], 'user:1')).toThrow();
      expect(repo.contractDates('http://synthetic', 1)).toHaveLength(0); expect(repo.scannedCount()).toBe(1);
    } finally { db.close(); }
  });
});
