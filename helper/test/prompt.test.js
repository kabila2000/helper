import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSystemPrompt, describeLocation, sessionDigest, matrixDigest, starterPrompts } from '../src/prompt.js';

const debuggingSession = {
  id: 's1',
  title: 'Invoice list crashes the dashboard',
  category: 'debugging',
  status: 'open',
  description: 'Only happens on the finance dashboard route.',
  answers: {
    expected: 'The invoice list renders with 50 rows.',
    actual: "TypeError: Cannot read properties of undefined (reading 'map')",
    repro: 'Open /dashboard/invoices as admin.',
    changed: 'Deployed the new API payload shape.',
  },
  matrix: null,
};

const decisionSession = {
  id: 's2',
  title: 'Stay or join the startup',
  category: 'decision',
  status: 'open',
  answers: { stakes: 'Two years of runway.' },
  matrix: {
    criteria: [
      { id: 'c1', label: 'Cost', weight: 3 },
      { id: 'c2', label: 'Fit', weight: 3 },
    ],
    options: [
      { id: 'o1', label: 'Stay' },
      { id: 'o2', label: 'Startup' },
    ],
    scores: { o1: { c1: 5, c2: 2 }, o2: { c1: 2, c2: 4 } },
  },
};

test('describeLocation covers every route', () => {
  assert.match(describeLocation({ section: 'home' }), /home screen/);
  assert.match(describeLocation({ section: 'session' }), /actively working/);
  assert.match(describeLocation({ section: 'new' }), /new-problem form/);
  assert.match(describeLocation({ section: 'library' }), /library/);
  assert.match(describeLocation({ section: 'knowledge', query: 'cors' }), /searching for "cors"/);
  assert.match(describeLocation({ section: 'knowledge' }), /browsing/);
  // Unknown/missing route falls back to home rather than crashing.
  assert.match(describeLocation({}), /home screen/);
});

test('sessionDigest includes only filled steps, flattened', () => {
  const digest = sessionDigest(debuggingSession);
  assert.equal(digest.length, 4);
  assert.ok(digest.some((l) => l.startsWith('What happened instead?')));
  assert.ok(digest.every((l) => !l.includes('\n')));

  const empty = sessionDigest({ category: 'everyday', answers: {} });
  assert.deepEqual(empty, []);
});

test('matrixDigest reports winner and margin', () => {
  const digest = matrixDigest(decisionSession.matrix);
  assert.match(digest, /Cost \(weight 3\)/);
  assert.match(digest, /1\. Stay — 21 pts \(70%\)/);
  assert.match(digest, /\[current winner\]/);
  assert.match(digest, /Margin between top two: 3 pts/);

  assert.equal(matrixDigest(null), null);
  assert.equal(matrixDigest({ options: [] }), null);
});

test('buildSystemPrompt grounds the model in the current problem', () => {
  const prompt = buildSystemPrompt({
    route: { section: 'session' },
    session: debuggingSession,
    matches: [{ title: 'TypeError: Cannot read properties', cause: 'undefined payload', fix: 'guard it' }],
    insights: [{ tone: 'good', text: 'Clear problem statement' }],
  });

  assert.match(prompt, /You are Helper/);
  assert.match(prompt, /currently on a problem session/);
  assert.match(prompt, /Invoice list crashes the dashboard/);
  assert.match(prompt, /TypeError: Cannot read properties of undefined/);
  assert.match(prompt, /Knowledge-base entries matched/);
  assert.match(prompt, /Clear problem statement/);
  assert.match(prompt, /debugging/);
});

test('buildSystemPrompt works without a session', () => {
  const prompt = buildSystemPrompt({ route: { section: 'home' } });
  assert.match(prompt, /home screen/);
  assert.ok(!prompt.includes('Current problem'));
  // Undefined optional pieces never leak into the prompt.
  assert.ok(!prompt.includes('undefined'));
});

test('buildSystemPrompt includes the decision matrix', () => {
  const prompt = buildSystemPrompt({ route: { section: 'session' }, session: decisionSession });
  assert.match(prompt, /Their decision matrix:/);
  assert.match(prompt, /\[current winner\]/);
});

test('buildSystemPrompt gates creator talk and self-introduction', () => {
  // The identity facts must be present with and without a session...
  const home = buildSystemPrompt({ route: { section: 'home' } });
  assert.match(home, /Nathan Delali Duho/);

  const session = buildSystemPrompt({ route: { section: 'session' }, session: debuggingSession });
  assert.match(session, /Nathan Delali Duho/);
  assert.match(session, /My creator is Nathan Delali Duho/);
  assert.match(session, /I'm Helper, the built-in assistant of a problem-solving workbench/);

  // ...but only surfaced on a direct ask, never proactively.
  assert.match(session, /only mention this when the user directly asks/i);
  assert.match(session, /only when the user tells you to/i);
  assert.match(session, /Never mention your creator[\s\S]*?proactively/i);
});

test('starterPrompts change with context', () => {
  const dbg = starterPrompts({ section: 'session' }, { category: 'debugging' });
  assert.ok(dbg.some((p) => /error/i.test(p)));

  const dec = starterPrompts({ section: 'session' }, { category: 'decision' });
  assert.ok(dec.some((p) => /devil/i.test(p)));

  const home = starterPrompts({ section: 'home' }, null);
  assert.ok(home.length >= 3);
  assert.ok(home.every((p) => typeof p === 'string' && p.length > 0));
});
