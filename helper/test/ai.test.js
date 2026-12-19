import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toMessages, DEFAULT_MODEL, loadModel, saveModel,
  loadProvider, saveProvider, PROVIDERS, resolveProvider,
  GROQ_DEFAULT_MODEL, WEBLLM_DEFAULT_MODEL,
  loadTemperature, saveTemperature, DEFAULT_TEMPERATURE,
  estimateTokens, historyTokens, contextTokens, tokenLevel, CONTEXT_BUDGET,
} from '../src/ai.js';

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

test('provider defaults to auto and never throws without storage', () => {
  assert.equal(loadProvider(), 'auto');
  assert.ok(PROVIDERS.includes('auto'));
  assert.doesNotThrow(() => saveProvider('groq'));
  assert.equal(loadProvider(), 'auto'); // no storage in Node — stays at the default
});

test('temperature defaults, clamps, and validates', () => {
  // No storage in Node: always the default.
  assert.equal(loadTemperature(), DEFAULT_TEMPERATURE);
  assert.equal(DEFAULT_TEMPERATURE, 0.7);

  // Invalid values fall back to the default instead of throwing.
  assert.equal(saveTemperature('not-a-number'), DEFAULT_TEMPERATURE);
  assert.equal(saveTemperature(-1), DEFAULT_TEMPERATURE);
  assert.equal(saveTemperature(99), DEFAULT_TEMPERATURE);
});

test('resolveProvider honors an explicit choice without any network', async () => {
  assert.equal(await resolveProvider('ollama'), 'ollama');
  assert.equal(await resolveProvider('groq'), 'groq');
  assert.equal(await resolveProvider('webllm'), 'webllm');
});

test('auto resolution falls through to the in-browser model when nothing else exists', async () => {
  // Node: the local probe cannot resolve a relative URL, and there is no key —
  // so 'auto' must land on the browser model rather than throw.
  assert.equal(await resolveProvider('auto'), 'webllm');
});

test('models are stored per provider', () => {
  assert.equal(loadModel('groq'), GROQ_DEFAULT_MODEL);
  assert.equal(loadModel('webllm'), WEBLLM_DEFAULT_MODEL);
  assert.equal(loadModel('auto'), DEFAULT_MODEL); // 'auto' scopes to the ollama slot
  assert.doesNotThrow(() => saveModel('llama-3.1-8b-instant', 'groq'));
  assert.equal(loadModel('groq'), GROQ_DEFAULT_MODEL); // still no storage in Node
  assert.equal(loadModel('ollama'), DEFAULT_MODEL); // untouched by the groq write
});

test('estimateTokens approximates at ~4 chars per token', () => {
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens(null), 0);
  assert.equal(estimateTokens('abcd'), 1);
  assert.equal(estimateTokens('a'.repeat(400)), 100);
  assert.equal(estimateTokens('four score and seven years ago'), 8); // ceil(31/4)
});

test('historyTokens and contextTokens add up', () => {
  const history = [
    { role: 'user', content: 'a'.repeat(40) }, // 10
    { role: 'assistant', content: 'b'.repeat(80) }, // 20
  ];
  assert.equal(historyTokens(history), 30);
  assert.equal(historyTokens([]), 0);

  // system + history + 32 tokens of framing slack
  assert.equal(contextTokens(history, 'c'.repeat(40)), 10 + 30 + 32);
  assert.equal(contextTokens([], ''), 32);
});

test('tokenLevel steps ok → warn → hot against the budget', () => {
  assert.equal(CONTEXT_BUDGET, 4096);
  assert.equal(tokenLevel(0), 'ok');
  assert.equal(tokenLevel(3071), 'ok'); // just under 75%
  assert.equal(tokenLevel(3072), 'warn'); // exactly 75%
  assert.equal(tokenLevel(3686), 'warn'); // just under 90%
  assert.equal(tokenLevel(3687), 'hot'); // just over 90%
  assert.equal(tokenLevel(CONTEXT_BUDGET * 2), 'hot');
});
