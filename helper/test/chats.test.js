import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanMessages,
  titleOf,
  createChat,
  migrateChats,
  activeChat,
  removeChat,
  insertChat,
  splitOlder,
} from '../src/chats.js';

test('cleanMessages keeps only valid messages, capped and ordered', () => {
  assert.deepEqual(cleanMessages(null), []);
  assert.deepEqual(cleanMessages('nope'), []);
  assert.deepEqual(cleanMessages([{ role: 'system', content: 'x' }, { role: 'user' }, { role: 'user', content: '' }]), []);

  const msgs = [
    { role: 'user', content: 'a' },
    { role: 'assistant', content: 'b', stats: { seconds: 1 } },
    { role: 'user', content: 'c' },
  ];
  assert.equal(cleanMessages(msgs).length, 3);
  assert.equal(cleanMessages(msgs, 2).length, 2); // newest kept
  assert.equal(cleanMessages(msgs, 2)[1].content, 'c');
});

test('titleOf uses the first question, cleaned and cut', () => {
  assert.equal(titleOf([]), 'New chat');
  assert.equal(titleOf([{ role: 'assistant', content: 'hi' }]), 'New chat');
  assert.equal(titleOf([{ role: 'user', content: '  Should I   move?  ' }]), 'Should I move?');
  assert.equal(titleOf([{ role: 'user', content: 'x'.repeat(80) }]).length, 42);
  assert.ok(titleOf([{ role: 'user', content: 'x'.repeat(80) }]).endsWith('…'));
  assert.equal(titleOf(null), 'New chat');
});

test('createChat produces a unique id and derives the title', () => {
  const a = createChat([{ role: 'user', content: 'Fix my bike' }]);
  const b = createChat([]);
  assert.notEqual(a.id, b.id);
  assert.equal(a.title, 'Fix my bike');
  assert.equal(b.title, 'New chat');
  assert.equal(a.messages.length, 1);
  assert.ok(Number.isFinite(a.created) && Number.isFinite(a.updated));
});

test('migrateChats: legacy single chat becomes chat #1', () => {
  const legacy = [
    { role: 'user', content: 'Old question', ts: 1 },
    { role: 'assistant', content: 'Old answer', ts: 2 },
  ];
  const state = migrateChats(null, legacy);
  assert.equal(state.v, 1);
  assert.equal(state.chats.length, 1);
  assert.equal(state.activeId, state.chats[0].id);
  assert.equal(state.chats[0].title, 'Old question');
  assert.equal(state.chats[0].messages.length, 2);
});

test('migrateChats: a valid blob wins, bad activeId falls back, junk is cleaned', () => {
  const blob = {
    v: 1,
    activeId: 'missing-id',
    chats: [
      { id: 'c1', title: 'First', created: 10, updated: 20, messages: [{ role: 'user', content: 'First' }] },
      { id: 'c2', messages: [{ role: 'assistant', content: 'no user q' }] }, // no title/created
      { id: 999, messages: 'junk' }, // dropped: bad id + messages
      null, // dropped
    ],
  };
  const state = migrateChats(blob, [{ role: 'user', content: 'ignored' }]);
  assert.equal(state.chats.length, 2);
  assert.equal(state.activeId, 'c1'); // activeId missing -> first chat
  assert.equal(state.chats[1].title, 'New chat'); // derived title
  assert.ok(Number.isFinite(state.chats[1].created));

  // empty/invalid blobs seed a chat from legacy
  assert.equal(migrateChats({ chats: [] }, []).chats.length, 1);
  assert.equal(migrateChats('garbage').chats.length, 1);
});

test('removeChat drops the chat, moves the active pointer, and never empties', () => {
  const state = {
    v: 1,
    activeId: 'c2',
    chats: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
  };
  const after = removeChat(state, 'c2'); // deleting active -> right-hand neighbour
  assert.deepEqual(after.chats.map((c) => c.id), ['c1', 'c3']);
  assert.equal(after.activeId, 'c3'); // slid into the deleted slot

  assert.equal(removeChat(state, 'nope'), state); // unknown id: same object (no-op)
  const solo = { v: 1, activeId: 'c1', chats: [{ id: 'c1' }] };
  assert.equal(removeChat(solo, 'c1'), solo); // last chat survives
});

test('insertChat restores at the index and activates it (undo path)', () => {
  const state = { v: 1, activeId: 'c3', chats: [{ id: 'c1' }, { id: 'c3' }] };
  const back = insertChat(state, { id: 'c2' }, 1);
  assert.deepEqual(back.chats.map((c) => c.id), ['c1', 'c2', 'c3']);
  assert.equal(back.activeId, 'c2');
  // out-of-range indexes clamp instead of throwing
  assert.equal(insertChat(state, { id: 'x' }, 99).chats.at(-1).id, 'x');
  assert.equal(insertChat(state, { id: 'y' }, -5).chats[0].id, 'y');
});

test('splitOlder hides everything but the last messages', () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ role: 'user', content: `m${i}` }));
  const { older, recent } = splitOlder(many, 6);
  assert.equal(older.length, 4);
  assert.equal(recent.length, 6);
  assert.equal(older[0].content, 'm0');
  assert.equal(recent[0].content, 'm4');
  assert.equal(recent.at(-1).content, 'm9');

  // short chats are never split
  assert.deepEqual(splitOlder(many.slice(0, 6), 6), { older: [], recent: many.slice(0, 6) });
  assert.deepEqual(splitOlder([], 6), { older: [], recent: [] });
  assert.deepEqual(splitOlder(undefined), { older: [], recent: [] });
});
