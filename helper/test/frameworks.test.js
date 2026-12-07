import test from 'node:test';
import assert from 'node:assert/strict';
import { frameworks, getFramework } from '../src/frameworks/index.js';

test('registry exposes the three frameworks', () => {
  assert.equal(frameworks.length, 3);
  assert.deepEqual(frameworks.map((f) => f.id).sort(), ['debugging', 'decision', 'everyday']);
  assert.equal(getFramework('everyday').label, 'Everyday life');
  assert.equal(getFramework('nope'), null);
});

test('every framework has steps and functions for insights and plans', () => {
  for (const f of frameworks) {
    assert.ok(f.steps.length >= 3, `${f.id} has steps`);
    for (const step of f.steps) {
      assert.ok(step.id && step.title && step.type, `${f.id} step shape`);
      assert.ok(['textarea', 'list', 'choice'].includes(step.type), `${f.id}/${step.id} type`);
      if (step.type === 'choice') assert.ok(step.options?.length >= 2, `${f.id}/${step.id} options`);
    }
    assert.equal(typeof f.insights, 'function');
    assert.equal(typeof f.plan, 'function');
  }
});

test('everyday insights flag a blank start', () => {
  const everyday = getFramework('everyday');
  const insights = everyday.insights({});
  assert.ok(insights.some((i) => i.tone === 'warn'));
});

test('everyday insights reward a well-worked session', () => {
  const everyday = getFramework('everyday');
  const insights = everyday.insights({
    what: 'I keep saying yes to extra work and my own tasks slip to the weekend every single week.',
    tried: 'Set a reminder\nAsked Sam to take one thing',
    cost: 'Another month of lost weekends.',
    control: 'How fast I reply\nWhat I say yes to\nMy calendar',
    smallest: 'Block Friday morning and decline one request in writing.',
  });

  assert.ok(insights.every((i) => i.tone !== 'warn'), JSON.stringify(insights, null, 2));
  assert.ok(insights.some((i) => i.tone === 'good'));
});

test('everyday plan commits a first step and a 48-hour checkpoint', () => {
  const everyday = getFramework('everyday');
  const plan = everyday.plan({
    control: 'My inbox',
    smallest: 'Unsubscribe from 5 newsletters',
  });

  assert.equal(plan.length, 3);
  assert.match(plan[0].text, /Unsubscribe from 5 newsletters/);
  assert.equal(plan[0].when, 'Today');
  assert.equal(plan[2].when, 'In 48 hours');
});

test('everyday plan still works with empty answers', () => {
  const plan = getFramework('everyday').plan({});
  assert.equal(plan.length, 3);
  assert.match(plan[0].text, /smallest 15-minute step/i);
});

test('debugging insights demand the exact error and a repro', () => {
  const debugging = getFramework('debugging');
  const bare = debugging.insights({});
  assert.ok(bare.some((i) => /exact error/i.test(i.text)));
  assert.ok(bare.some((i) => /minimal repro/i.test(i.text)));

  const full = debugging.insights({
    expected: 'A list of invoices',
    actual: "TypeError: Cannot read properties of undefined (reading 'map') at InvoiceList",
    repro: 'One invoice without items',
    changed: 'My code',
  });
  assert.ok(full.every((i) => i.tone !== 'warn'));
});

test('debugging insights react to what changed last', () => {
  const debugging = getFramework('debugging');
  const depInsight = debugging.insights({ changed: 'Dependencies' });
  assert.ok(depInsight.some((i) => /Dependency change/i.test(i.text)));

  const dataInsight = debugging.insights({ changed: 'Data' });
  assert.ok(dataInsight.some((i) => /payload/i.test(i.text)));
});

test('debugging plan uses the top knowledge match when available', () => {
  const debugging = getFramework('debugging');
  const matches = [{ title: "TypeError: Cannot read properties of undefined" }];
  const plan = debugging.plan({ repro: 'yes' }, { matches });

  assert.match(plan[1].text, /Cannot read properties of undefined/);
  assert.match(plan[2].text, /guard or a regression test/i);
});
