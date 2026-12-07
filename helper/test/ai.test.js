import test from 'node:test';
import assert from 'node:assert/strict';
import { toMessages, DEFAULT_MODEL, loadModel, saveModel } from '../src/ai.js';

test('toMessages builds a system-first message list', () => {
  const messages = toMessages(
    'You are Helper.',
    [
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'answer' },
      { role: 'system', content: 'never leaks from history' },
      { role: 'user', content: '' }, // dropped: empty
    ],
    'the real question'
  );

  assert.deepEqual(messages, [
    { role: 'system', content: 'You are Helper.' },
    { role: 'user', content: 'first' },
    { role: 'assistant', content: 'answer' },
    { role: 'user', content: 'the real question' },
  ]);
});

test('toMessages works without a system prompt or history', () => {
  assert.deepEqual(toMessages('', null, 'hi'), [{ role: 'user', content: 'hi' }]);
  assert.deepEqual(toMessages(undefined, undefined, 'hi'), [{ role: 'user', content: 'hi' }]);
});

test('model choice persists when storage exists, defaults otherwise', () => {
  // Node has no localStorage: falls back to the default without throwing.
  assert.equal(loadModel(), DEFAULT_MODEL);
  assert.doesNotThrow(() => saveModel('qwen2.5:7b'));
  assert.equal(loadModel(), DEFAULT_MODEL);
});
