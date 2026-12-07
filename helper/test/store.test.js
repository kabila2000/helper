import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, memoryStorage } from '../src/store.js';

test('create stores a valid session with defaults', () => {
  const store = createStore(memoryStorage());
  const s = store.create({ title: '  Fix the leaky tap  ', category: 'everyday', description: ' kitchen ' });

  assert.equal(s.title, 'Fix the leaky tap');
  assert.equal(s.category, 'everyday');
  assert.equal(s.description, 'kitchen');
  assert.equal(s.status, 'open');
  assert.deepEqual(s.answers, {});
  assert.equal(s.matrix, null);
  assert.ok(s.id);
  assert.ok(s.createdAt > 0);
});

test('create rejects a session without a title or category', () => {
  const store = createStore(memoryStorage());
  assert.throws(() => store.create({ title: '   ', category: 'everyday' }), /title/);
  assert.throws(() => store.create({ title: 'Something', category: '' }), /category/);
});

test('get returns the session or null', () => {
  const store = createStore(memoryStorage());
  const s = store.create({ title: 'Find my keys', category: 'everyday' });
  assert.equal(store.get(s.id).id, s.id);
  assert.equal(store.get('nope'), null);
});

test('sessions persist across store instances sharing a storage', () => {
  const storage = memoryStorage();
  const first = createStore(storage);
  const s = first.create({ title: 'Persist me', category: 'debugging' });
  first.update(s.id, { answers: { goal: 'ship it' } });

  const second = createStore(storage);
  const loaded = second.get(s.id);
  assert.equal(loaded.title, 'Persist me');
  assert.deepEqual(loaded.answers, { goal: 'ship it' });
});

test('list sorts by most recently updated', async () => {
  const store = createStore(memoryStorage());
  const a = store.create({ title: 'A', category: 'everyday' });
  const b = store.create({ title: 'B', category: 'everyday' });
  await new Promise((r) => setTimeout(r, 5));
  store.update(b.id, { status: 'solved' }); // B becomes newest
  await new Promise((r) => setTimeout(r, 5));
  store.create({ title: 'C', category: 'everyday' }); // then C

  assert.deepEqual(store.list().map((s) => s.title), ['C', 'B', 'A']);
  assert.ok(a.id);
});

test('list filters by status and query', () => {
  const store = createStore(memoryStorage());
  const a = store.create({ title: 'Repair the bike', category: 'everyday' });
  store.create({ title: 'Fix the build', category: 'debugging' });
  store.update(a.id, { status: 'solved' });

  assert.equal(store.list({ status: 'open' }).length, 1);
  assert.equal(store.list({ status: 'solved' }).length, 1);
  assert.equal(store.list({ query: 'build' }).length, 1);
  assert.equal(store.list({ query: 'BIKE' }).length, 1);
  assert.equal(store.list({ query: 'zzz' }).length, 0);
});

test('update merges a patch, keeps the id, and bumps updatedAt', async () => {
  const store = createStore(memoryStorage());
  const s = store.create({ title: 'Original', category: 'decision' });
  await new Promise((r) => setTimeout(r, 5));

  const updated = store.update(s.id, { title: 'Renamed', status: 'solved' });
  assert.equal(updated.id, s.id);
  assert.equal(updated.title, 'Renamed');
  assert.equal(updated.status, 'solved');
  assert.ok(updated.updatedAt >= s.updatedAt);
  assert.equal(store.list().length, 1);
});

test('update on a missing id returns null', () => {
  const store = createStore(memoryStorage());
  assert.equal(store.update('ghost', { title: 'x' }), null);
});

test('remove deletes exactly one session', () => {
  const store = createStore(memoryStorage());
  const a = store.create({ title: 'A', category: 'everyday' });
  store.create({ title: 'B', category: 'everyday' });

  assert.equal(store.remove(a.id), true);
  assert.equal(store.remove(a.id), false);
  assert.equal(store.list().length, 1);
});

test('corrupt storage data is ignored instead of crashing', () => {
  const storage = memoryStorage();
  storage.setItem('helper.sessions.v1', '{not json');
  const store = createStore(storage);
  assert.deepEqual(store.list(), []);
  assert.equal(store.stats().total, 0);

  storage.setItem('helper.sessions.v1', '{"a":1}');
  assert.deepEqual(store.list(), []);
});

test('stats aggregates totals by status and category', () => {
  const store = createStore(memoryStorage());
  const a = store.create({ title: 'A', category: 'everyday' });
  store.create({ title: 'B', category: 'everyday' });
  store.create({ title: 'C', category: 'debugging' });
  store.update(a.id, { status: 'solved' });

  const stats = store.stats();
  assert.equal(stats.total, 3);
  assert.equal(stats.open, 2);
  assert.equal(stats.solved, 1);
  assert.deepEqual(stats.byCategory, { everyday: 2, debugging: 1 });
});

test('clear wipes all sessions', () => {
  const store = createStore(memoryStorage());
  store.create({ title: 'A', category: 'everyday' });
  store.clear();
  assert.equal(store.list().length, 0);
});
