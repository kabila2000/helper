import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTime, SHORTCUTS, matchShortcut, countMatches, nextIndex, summarizeChat, stripForSpeech, shouldAutoSend } from '../src/shortcuts.js';

test('formatTime renders local HH:MM and blanks bad input', () => {
  const ts = new Date(2026, 11, 19, 9, 5).getTime(); // 09:05 local
  assert.equal(formatTime(ts), '09:05');

  const noon = new Date(2026, 0, 1, 12, 0).getTime();
  assert.equal(formatTime(noon), '12:00');

  assert.equal(formatTime(null), '');
  assert.equal(formatTime(undefined), '');
  assert.equal(formatTime(NaN), '');
  assert.equal(formatTime(-5), '');
  assert.equal(formatTime('nope'), '');
});

test('SHORTCUTS is a documented, non-empty list', () => {
  assert.ok(SHORTCUTS.length >= 8);
  for (const s of SHORTCUTS) {
    assert.ok(s.keys && typeof s.keys === 'string', 'each shortcut has keys');
    assert.ok(s.what && typeof s.what === 'string', 'each shortcut says what it does');
  }
  // The overlay documents exactly the actions matchShortcut can return.
  assert.ok(SHORTCUTS.some((s) => s.keys.includes('⌘K')));
  assert.ok(SHORTCUTS.some((s) => s.keys === 'Alt + R'));
  assert.ok(SHORTCUTS.some((s) => s.keys === 'Alt + C'));
  assert.ok(SHORTCUTS.some((s) => s.keys === '?'));
});

test('matchShortcut maps the keyboard', () => {
  const key = (k, mods = {}) => ({ key: k, ...mods });

  // Toggle works everywhere, including while typing.
  assert.equal(matchShortcut(key('k', { metaKey: true })), 'toggle');
  assert.equal(matchShortcut(key('k', { ctrlKey: true })), 'toggle');
  assert.equal(matchShortcut(key('k', { metaKey: true }), { typing: true }), 'toggle');

  // Alt shortcuts — safe in the composer, blocked in ordinary fields.
  assert.equal(matchShortcut(key('r', { altKey: true })), 'regen');
  assert.equal(matchShortcut(key('c', { altKey: true })), 'copy');
  assert.equal(matchShortcut(key('r', { altKey: true }), { composer: true }), 'regen');
  assert.equal(matchShortcut(key('R', { altKey: true })), 'regen'); // shift-agnostic
  assert.equal(matchShortcut(key('r', { altKey: true }), { typing: true }), null);

  // ? opens help only when not typing.
  assert.equal(matchShortcut(key('?')), 'help');
  assert.equal(matchShortcut(key('?'), { typing: true }), null);

  // Nothing matches for plain keys or foreign combos.
  assert.equal(matchShortcut(key('r')), null);
  assert.equal(matchShortcut(key('k', { metaKey: true, altKey: true })), null);
  assert.equal(matchShortcut(key('Enter')), null);
  assert.equal(matchShortcut(key('')), null);
  assert.equal(matchShortcut({}), null);
});

test('countMatches counts case-insensitively and non-overlapping', () => {
  assert.equal(countMatches('Hello hello HELLO', 'hello'), 3);
  assert.equal(countMatches('aaaa', 'aa'), 2); // non-overlapping
  assert.equal(countMatches('nothing here', 'zzz'), 0);
  assert.equal(countMatches('text', ''), 0);
  assert.equal(countMatches(null, 'x'), 0);
});

test('nextIndex wraps around in both directions', () => {
  assert.equal(nextIndex(0, 5, 1), 1);
  assert.equal(nextIndex(4, 5, 1), 0); // forward wrap
  assert.equal(nextIndex(0, 5, -1), 4); // backward wrap
  assert.equal(nextIndex(2, 5, -1), 1);
  assert.equal(nextIndex(0, 1, 1), 0); // single match
  assert.equal(nextIndex(0, 0, 1), -1); // no matches
  assert.equal(nextIndex(-1, 3, 1), 0);
});

test('summarizeChat reports volume, speed, tokens and feedback', () => {
  const empty = summarizeChat([]);
  assert.deepEqual(empty, { questions: 0, replies: 0, avgSeconds: null, totalTokens: 0, up: 0, down: 0, noted: 0 });

  const chat = [
    { role: 'user', content: 'q1' },
    { role: 'assistant', content: 'a1'.repeat(10), stats: { seconds: '2.0', tokens: 40 }, feedback: 1 },
    { role: 'user', content: 'q2' },
    { role: 'assistant', content: 'a2', stats: { seconds: '4.0', tokens: 10 }, feedback: -1, feedbackNote: 'too long' },
    { role: 'assistant', content: 'no stats here' }, // counted, no timing
  ];
  const s = summarizeChat(chat);
  assert.equal(s.questions, 2);
  assert.equal(s.replies, 3);
  assert.equal(s.avgSeconds, 3); // (2 + 4) / 2 — the statless reply is skipped
  assert.equal(s.totalTokens, 54); // 40 + 10 + ceil(13/4)
  assert.equal(s.up, 1);
  assert.equal(s.down, 1);
  assert.equal(s.noted, 1);
});

test('stripForSpeech removes markdown but keeps the words', () => {
  const md = [
    '## Fix the bug',
    '',
    'Use **guard** and `?.` on [line 4](https://example.com).',
    '',
    '```js',
    'if (!x) return;',
    '```',
    '',
    '- first item',
    '2. second item',
  ].join('\n');

  const spoken = stripForSpeech(md);
  assert.ok(!spoken.includes('##'));
  assert.ok(!spoken.includes('**'));
  assert.ok(!spoken.includes('`'));
  assert.ok(!spoken.includes(']('));
  assert.ok(!spoken.includes('```'));
  assert.ok(spoken.includes('Fix the bug'));
  assert.ok(spoken.includes('guard'));
  assert.ok(spoken.includes('if (!x) return;')); // code survives
  assert.ok(spoken.includes('first item'));
  assert.ok(spoken.includes('second item'));
  assert.ok(!/\n/.test(spoken)); // single line for the synthesiser

  assert.equal(stripForSpeech(null), '');
  assert.equal(stripForSpeech(undefined), '');
});

test('shouldAutoSend only fires when speech was heard, there is text, and we are idle', () => {
  // happy path: heard words, box has text, not busy
  assert.equal(shouldAutoSend({ heard: true, text: 'what is my next step', busy: false }), true);

  // no speech this session (mic clicked by accident) -> never send
  assert.equal(shouldAutoSend({ heard: false, text: 'old typed text', busy: false }), false);

  // heard speech but the transcript came out empty/whitespace
  assert.equal(shouldAutoSend({ heard: true, text: '   ', busy: false }), false);
  assert.equal(shouldAutoSend({ heard: true, text: '', busy: false }), false);
  assert.equal(shouldAutoSend({ heard: true, busy: false }), false);

  // a reply is already streaming -> do not fire a second request
  assert.equal(shouldAutoSend({ heard: true, text: 'send this', busy: true }), false);

  // missing/odd input stays safe
  assert.equal(shouldAutoSend(), false);
  assert.equal(shouldAutoSend(null), false);
  assert.equal(shouldAutoSend({ heard: true, text: 12345, busy: false }), true); // non-empty coerced
});
