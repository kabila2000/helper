import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionToMarkdown, slugify } from '../src/markdown.js';
import { getFramework } from '../src/frameworks/index.js';

const baseSession = {
  id: 's1',
  title: 'Procrastinating on my tax return',
  category: 'everyday',
  description: 'Filed late every year for three years.',
  status: 'open',
  answers: {
    what: 'I start late every year and end up paying a penalty for no reason.',
    control: 'My Sunday mornings',
    smallest: 'Gather the three forms this Sunday.',
  },
  matrix: null,
  createdAt: 1,
  updatedAt: Date.now(),
};

test('sessionToMarkdown includes title, context and answered steps', () => {
  const md = sessionToMarkdown(baseSession, getFramework('everyday'));

  assert.match(md, /^# Procrastinating on my tax return/m);
  assert.match(md, /\*\*Category:\*\* Everyday life/);
  assert.match(md, /Filed late every year/);
  assert.match(md, /## Problem breakdown/);
  assert.match(md, /### What's going on\?/);
  assert.match(md, /Gather the three forms this Sunday/);
});

test('sessionToMarkdown includes insights and a checked action plan', () => {
  const md = sessionToMarkdown(baseSession, getFramework('everyday'));

  assert.match(md, /## Insights/);
  assert.match(md, /## Action plan/);
  assert.match(md, /- \[ \] \*\*Today\*\* — Do: Gather the three forms/);
});

test('sessionToMarkdown renders the decision matrix as a table with a winner', () => {
  const session = {
    ...baseSession,
    title: 'Job or startup',
    category: 'decision',
    answers: { frame: 'Stay or go' },
    matrix: {
      options: [
        { id: 'a', label: 'Stay' },
        { id: 'b', label: 'Startup' },
      ],
      criteria: [
        { id: 'pay', label: 'Pay', weight: 3 },
        { id: 'fun', label: 'Fun', weight: 1 },
      ],
      scores: { a: { pay: 5, fun: 1 }, b: { pay: 2, fun: 5 } },
    },
  };

  const md = sessionToMarkdown(session, getFramework('decision'));

  assert.match(md, /## Decision matrix/);
  assert.match(md, /\| Option \| Pay \(w3\) \| Fun \(w1\) \| Score \| % \|/);
  assert.match(md, /\*\*Winner:\*\* Stay/);
  // Stay: 15 + 1 = 16; Startup: 6 + 5 = 11.
  assert.match(md, /\| Stay \| 5 \| 1 \| 16 \|/);
});

test('sessionToMarkdown tolerates a missing framework', () => {
  const md = sessionToMarkdown(baseSession, null);
  assert.match(md, /# Procrastinating on my tax return/);
  assert.match(md, /category/i);
});

test('pipe characters in answers do not break the table', () => {
  const session = {
    ...baseSession,
    category: 'decision',
    answers: {},
    matrix: {
      options: [{ id: 'a', label: 'A | B' }],
      criteria: [{ id: 'c', label: 'C', weight: 1 }],
      scores: { a: { c: 3 } },
    },
  };
  const md = sessionToMarkdown(session, getFramework('decision'));
  assert.match(md, /A \\| B/);
});

test('slugify produces filename-safe ids', () => {
  assert.equal(slugify('Fix the build!'), 'fix-the-build');
  assert.equal(slugify('  ---  '), 'problem');
  assert.equal(slugify(''), 'problem');
  assert.ok(slugify('A'.repeat(200)).length <= 48);
});
