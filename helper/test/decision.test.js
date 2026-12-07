import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decisionFramework,
  defaultMatrix,
  rankMatrix,
  sensitivity,
  clampScore,
  scoreValue,
  gutMismatch,
} from '../src/frameworks/decision.js';

function makeMatrix(overrides = {}) {
  return {
    options: [
      { id: 'a', label: 'Stay' },
      { id: 'b', label: 'Move' },
    ],
    criteria: [
      { id: 'cost', label: 'Cost', weight: 3 },
      { id: 'fit', label: 'Fit', weight: 1 },
    ],
    scores: { a: {}, b: {} },
    ...overrides,
  };
}

test('defaultMatrix is ready to edit', () => {
  const m = defaultMatrix();
  assert.equal(m.options.length, 2);
  assert.ok(m.criteria.length >= 3);
  assert.ok(m.criteria.every((c) => Number(c.weight) > 0));
});

test('rankMatrix orders by weighted score', () => {
  const m = makeMatrix({
    scores: {
      a: { cost: 2, fit: 5 }, // 2*3 + 5*1 = 11
      b: { cost: 5, fit: 2 }, // 5*3 + 2*1 = 17
    },
  });

  const ranked = rankMatrix(m);
  assert.deepEqual(ranked.map((r) => r.optionId), ['b', 'a']);
  assert.equal(ranked[0].rank, 1);
  assert.ok(ranked[0].raw > ranked[1].raw);
  assert.ok(ranked[0].pct > 0 && ranked[0].pct <= 100);
});

test('unfilled scores count as 0, not a free mid-score', () => {
  const ranked = rankMatrix(makeMatrix());
  assert.equal(ranked[0].raw, 0);
  assert.equal(ranked[0].pct, 0);
});

test('ties break alphabetically so output is deterministic', () => {
  const m = makeMatrix({
    options: [
      { id: 'z', label: 'Zebra' },
      { id: 'a', label: 'Alpha' },
    ],
    scores: { z: { cost: 3, fit: 3 }, a: { cost: 3, fit: 3 } },
  });
  assert.deepEqual(rankMatrix(m).map((r) => r.label), ['Alpha', 'Zebra']);
});

test('a heavier criterion dominates the ranking', () => {
  const m = makeMatrix({
    criteria: [
      { id: 'cost', label: 'Cost', weight: 9 },
      { id: 'fit', label: 'Fit', weight: 1 },
    ],
    scores: {
      a: { cost: 5, fit: 1 }, // 45 + 1 = 46
      b: { cost: 4, fit: 5 }, // 36 + 5 = 41
    },
  });
  assert.equal(rankMatrix(m)[0].optionId, 'a');
});

test('sensitivity reports a criterion-dependent winner', () => {
  const m = makeMatrix({
    scores: {
      a: { cost: 5, fit: 5 }, // 15 + 5 = 20
      b: { cost: 4, fit: 4 }, // 12 + 4 = 16
    },
  });
  // Losing cost entirely (5→1) costs 12 points; a still leads 8 vs 19? compute:
  // flipped cost: a = 1*3 + 5 = 8, b = 5*3 + 4 = 19 → b wins.
  const notes = sensitivity(m);
  assert.equal(notes.length, 2);
  assert.equal(notes.find((n) => n.criterionId === 'cost').winnerHolds, false);
});

test('sensitivity confirms a robust winner when the gap is large', () => {
  const m = makeMatrix({
    criteria: [
      { id: 'c1', label: 'One', weight: 1 },
      { id: 'c2', label: 'Two', weight: 1 },
      { id: 'c3', label: 'Three', weight: 1 },
    ],
    scores: {
      a: { c1: 5, c2: 5, c3: 5 },
      b: { c1: 1, c2: 1, c3: 1 },
    },
  });
  // Even losing one criterion completely: 1+5+5 = 11 vs 5+1+1 = 7.
  assert.ok(sensitivity(m).every((n) => n.winnerHolds));
});

test('sensitivity returns nothing for a single option', () => {
  const m = makeMatrix({ options: [{ id: 'a', label: 'Only' }] });
  assert.deepEqual(sensitivity(m), []);
});

test('clampScore and scoreValue normalise input', () => {
  assert.equal(clampScore('9'), 5);
  assert.equal(clampScore(0), 1);
  assert.equal(clampScore('abc'), 3);
  assert.equal(scoreValue(undefined), 0);
  assert.equal(scoreValue(''), 0);
  assert.equal(scoreValue(3.6), 4);
  assert.equal(scoreValue(-5), 1);
});

test('gutMismatch detects a disagreement with the matrix winner', () => {
  const m = makeMatrix({
    scores: { a: { cost: 5, fit: 5 }, b: { cost: 1, fit: 1 } },
  });
  assert.equal(gutMismatch('Stay', m), false);
  assert.equal(gutMismatch('Move', m), true);
  assert.equal(gutMismatch('', m), false);
});

test('decision framework steps cover framing, deadline and gut', () => {
  const ids = decisionFramework.steps.map((s) => s.id);
  assert.deepEqual(ids, ['frame', 'deadline', 'stakes', 'gut', 'musts']);
  const deadline = decisionFramework.steps.find((s) => s.id === 'deadline');
  assert.deepEqual(deadline.options, ['Today', 'This week', 'No rush']);
});

test('decision insights flag a gut/matrix disagreement', () => {
  const matrix = makeMatrix({
    scores: { a: { cost: 5, fit: 5 }, b: { cost: 1, fit: 1 } },
  });
  const answers = { frame: 'Stay or move?', deadline: 'Today', gut: 'Move' };
  const insights = decisionFramework.insights(answers, { matrix });

  assert.ok(insights.some((i) => i.tone === 'warn' && /matrix says Stay/i.test(i.text)));
  assert.ok(insights.some((i) => /deadline is today/i.test(i.text)));
});

test('decision plan names the current leader', () => {
  const matrix = makeMatrix({
    scores: { a: { cost: 5, fit: 5 }, b: { cost: 1, fit: 1 } },
  });
  const plan = decisionFramework.plan({ deadline: 'This week' }, { matrix });
  assert.match(plan[0].text, /Stay/);
  assert.equal(plan.length, 3);
});
