import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSystemPrompt, describeLocation, sessionDigest, matrixDigest, starterPrompts, followupPrompts, matchSlash, SLASH_COMMANDS, styleSuffix, nextStyle, styleInfo, ANSWER_STYLES, contextChips, addPrompt, removePrompt } from '../src/prompt.js';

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

test('followupPrompts react to the shape of the reply', () => {
  const numbered = followupPrompts({ section: 'session' }, { category: 'debugging' },
    'First, check the cable.\n2. Then restart.\n3. Finally update drivers.');
  assert.ok(numbered.includes('Which step should I do first?'));

  const code = followupPrompts({ section: 'session' }, null, 'Run `npm test` to see it.');
  assert.ok(code.includes('Explain that code line by line'));

  const risky = followupPrompts({ section: 'session' }, null, 'The main risk here is data loss.');
  assert.ok(risky.includes('How likely is that risk?'));
});

test('followupPrompts always return 3 distinct non-empty chips', () => {
  for (const session of [null, { category: 'debugging' }, { category: 'decision' }, { category: 'everyday' }]) {
    const chips = followupPrompts({ section: 'home' }, session, '');
    assert.equal(chips.length, 3);
    assert.equal(new Set(chips).size, 3);
    assert.ok(chips.every((c) => typeof c === 'string' && c.length > 0));
  }
});

test('followupPrompts prefer category-specific suggestions', () => {
  const dbg = followupPrompts({ section: 'session' }, { category: 'debugging' }, 'Try restarting it.');
  assert.ok(dbg.some((c) => /checklist|come back/i.test(c)));

  const every = followupPrompts({ section: 'session' }, { category: 'everyday' }, 'Start small.');
  assert.ok(every.some((c) => /5-minute|skip/i.test(c)));
});

test('matchSlash only responds to a leading slash word', () => {
  assert.deepEqual(matchSlash('hello'), []); // no slash
  assert.deepEqual(matchSlash('fix / this'), []); // slash mid-text
  assert.deepEqual(matchSlash('/fix the bug later'), []); // moved on to words

  const all = matchSlash('/');
  assert.ok(all.length >= 6);
  assert.ok(all.every((c) => c.cmd.startsWith('/') && c.label && c.prompt));

  const narrowed = matchSlash('/pla');
  assert.equal(narrowed.length, 1);
  assert.equal(narrowed[0].cmd, '/plan');
});

test('slash prompts are non-empty and end ready for typing', () => {
  for (const c of SLASH_COMMANDS) {
    assert.ok(c.cmd.startsWith('/') && !c.cmd.includes(' '));
    assert.ok(c.prompt.length > 0);
  }
  // The summarize command is a full message, not a prefix — that's fine too.
  assert.ok(SLASH_COMMANDS.some((c) => c.prompt.endsWith(' ') || c.prompt.endsWith('.')));
});

test('answer styles: balanced is silent, others suffix the prompt', () => {
  assert.equal(styleSuffix('balanced'), '');
  assert.equal(styleSuffix('unknown-style'), ''); // unknown behaves like balanced
  assert.match(styleSuffix('concise'), /concise/i);
  assert.match(styleSuffix('teacher'), /teach/i);
  assert.ok(ANSWER_STYLES.length === 3);
});

test('nextStyle cycles through every style and back', () => {
  assert.equal(nextStyle('balanced'), 'concise');
  assert.equal(nextStyle('concise'), 'teacher');
  assert.equal(nextStyle('teacher'), 'balanced');
  assert.equal(nextStyle('bogus'), 'balanced'); // unknown → first
  // Full cycle lands where it started.
  let s = 'balanced';
  for (let i = 0; i < 3; i++) s = nextStyle(s);
  assert.equal(s, 'balanced');
});

test('styleInfo falls back to the default style', () => {
  assert.equal(styleInfo('teacher').id, 'teacher');
  assert.equal(styleInfo('nope').id, 'balanced');
  assert.equal(styleInfo(undefined).id, 'balanced');
});

test('contextChips describe exactly what was attached', () => {
  assert.deepEqual(contextChips(), []);
  assert.deepEqual(contextChips({}), []);

  const full = contextChips({
    where: 'the home screen',
    problem: 'Wifi keeps dropping',
    insights: 3,
    matches: 2,
    deep: true,
    style: 'teacher',
  });
  assert.deepEqual(full, [
    '🐞 Wifi keeps dropping',
    '💡 3 insights',
    '📚 2 KB matches',
    '🧠 deep',
    '🎓 Teacher',
  ]);

  // problem wins over the generic location; singular forms; no style chip when balanced
  const minimal = contextChips({ where: 'home', problem: 'Late rent', insights: 1, matches: 1, style: 'balanced' });
  assert.deepEqual(minimal, ['🐞 Late rent', '💡 1 insight', '📚 1 KB match']);
  assert.deepEqual(contextChips({ where: 'the library' }), ['📍 the library']);
});

test('addPrompt keeps the library newest-first, deduped and capped', () => {
  const one = addPrompt([], '  Fix the leak first  ', 3);
  assert.equal(one.length, 1);
  assert.equal(one[0].text, 'Fix the leak first'); // trimmed
  assert.ok(one[0].id && one[0].ts);

  const two = addPrompt(one, 'Call the plumber', 3);
  assert.equal(two.length, 2);
  assert.equal(two[0].text, 'Call the plumber'); // newest first

  // exact duplicate moves to the top instead of repeating
  const dedup = addPrompt(two, 'Fix the leak first', 3);
  assert.equal(dedup.length, 2);
  assert.equal(dedup[0].text, 'Fix the leak first');

  // cap drops the oldest
  let list = [];
  for (const t of ['a', 'b', 'c', 'd']) list = addPrompt(list, t, 3);
  assert.equal(list.length, 3);
  assert.equal(list[0].text, 'd');
  assert.equal(list.at(-1).text, 'b');

  // empty text is ignored
  assert.equal(addPrompt([], '   ', 3).length, 0);
});

test('removePrompt deletes by id without touching anything else', () => {
  const list = addPrompt(addPrompt([], 'one'), 'two');
  const id = list[0].id;
  const out = removePrompt(list, id);
  assert.equal(out.length, 1);
  assert.equal(out[0].text, 'one');
  assert.equal(removePrompt(list, 'missing-id').length, 2); // unknown id: no-op
  assert.equal(list.length, 2); // input untouched
});
