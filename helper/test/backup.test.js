import test from 'node:test';
import assert from 'node:assert/strict';
import {
  serializeSessions,
  parseBackup,
  mergeSessions,
  backupFilename,
} from '../src/backup.js';

const session = (id, updatedAt = 1000, extra = {}) => ({
  id,
  title: `Problem ${id}`,
  category: 'everyday',
  description: '',
  status: 'open',
  answers: {},
  matrix: null,
  createdAt: 1,
  updatedAt,
  ...extra,
});

test('serializeSessions produces a versioned, parseable backup', () => {
  const raw = serializeSessions([session('a')]);
  const data = JSON.parse(raw);
  assert.equal(data.kind, 'helper-backup');
  assert.equal(data.version, 1);
  assert.equal(data.count, 1);
  assert.ok(data.exportedAt);
  assert.equal(data.sessions[0].id, 'a');
});

test('serializeSessions tolerates a non-array input', () => {
  const data = JSON.parse(serializeSessions(null));
  assert.deepEqual(data.sessions, []);
  assert.equal(data.count, 0);
});

test('parseBackup round-trips its own output', () => {
  const sessions = [session('a', 5), session('b', 9)];
  const parsed = parseBackup(serializeSessions(sessions));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.sessions.length, 2);
  assert.equal(parsed.skipped, 0);
});

test('parseBackup rejects empty, garbage, and foreign files', () => {
  assert.equal(parseBackup('').ok, false);
  assert.equal(parseBackup('   ').ok, false);
  assert.equal(parseBackup('not json at all').ok, false);
  assert.equal(parseBackup('"just a string"').ok, false);
  assert.equal(parseBackup('[1,2,3]').ok, false);
  assert.equal(parseBackup(JSON.stringify({ sessions: 'nope' })).ok, false);
  assert.equal(parseBackup(JSON.stringify({ kind: 'other-app', sessions: [session('a')] })).ok, false);
});

test('parseBackup keeps valid sessions and skips broken ones', () => {
  const raw = JSON.stringify({
    kind: 'helper-backup',
    sessions: [session('good'), { id: 'no-title' }, null, 42, session('also-good')],
  });
  const parsed = parseBackup(raw);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.sessions.map((s) => s.id), ['good', 'also-good']);
  assert.equal(parsed.skipped, 3);
});

test('parseBackup accepts a bare session array (hand-edited file)', () => {
  const parsed = parseBackup(JSON.stringify([session('x')]));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.sessions.length, 1);
});

test('parseBackup fails when no session is usable', () => {
  const parsed = parseBackup(JSON.stringify({ sessions: [{ bad: true }] }));
  assert.equal(parsed.ok, false);
  assert.match(parsed.error, /No usable sessions/);
});

test('mergeSessions adds new ids and keeps existing ones', () => {
  const { sessions, added, updated, kept } = mergeSessions(
    [session('a', 10)],
    [session('a', 10), session('b', 20)]
  );
  assert.equal(added, 1);
  assert.equal(updated, 0);
  assert.equal(kept, 1);
  assert.deepEqual(sessions.map((s) => s.id).sort(), ['a', 'b']);
});

test('mergeSessions prefers the newer copy on id conflicts', () => {
  const older = mergeSessions([session('a', 100)], [session('a', 50)]);
  assert.equal(older.updated, 0);
  assert.equal(older.sessions[0].updatedAt, 100);

  const newer = mergeSessions([session('a', 100)], [session('a', 150)]);
  assert.equal(newer.updated, 1);
  assert.equal(newer.sessions[0].updatedAt, 150);
});

test('mergeSessions replace mode drops everything not in the backup', () => {
  const { sessions, added, updated, kept } = mergeSessions(
    [session('a', 10), session('b', 10)],
    [session('b', 999), session('c', 10)],
    { mode: 'replace' }
  );
  assert.equal(added, 1); // c
  assert.equal(updated, 1); // b
  assert.equal(kept, 0); // a is gone
  assert.deepEqual(sessions.map((s) => s.id).sort(), ['b', 'c']);
  assert.equal(sessions.find((s) => s.id === 'b').updatedAt, 999);
});

test('mergeSessions sorts newest first and survives empty inputs', () => {
  const { sessions } = mergeSessions([session('old', 1)], [session('new', 50), session('old', 1)]);
  assert.deepEqual(sessions.map((s) => s.id), ['new', 'old']);

  const empty = mergeSessions([], []);
  assert.deepEqual(empty.sessions, []);
  assert.equal(empty.added, 0);
});

test('backupFilename is dated and ends in .json', () => {
  const name = backupFilename(new Date('2026-12-06T10:00:00Z'));
  assert.match(name, /^helper-backup-2026-12-06\.json$/);
});
