import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHelperServer } from '../server.js';

/** Minimal Ollama stand-in: /api/tags and a streaming /api/chat. */
function mockOllama() {
  return createServer((req, res) => {
    if (req.url === '/api/tags') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: 'llama3.2:latest', size: 2048 }, { name: 'qwen2.5:7b', size: 4096 }] }));
      return;
    }
    if (req.url === '/api/chat') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const payload = JSON.parse(body);
        if (payload.model === 'missing-model') {
          res.writeHead(404, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'model "missing-model" not found' }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        for (const token of ['Hello', ' from', ' Ollama']) {
          res.write(JSON.stringify({ message: { role: 'assistant', content: token }, done: false }) + '\n');
        }
        res.end(JSON.stringify({ message: { role: 'assistant', content: '' }, done: true }) + '\n');
      });
      return;
    }
    res.writeHead(404).end();
  });
}

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

async function startPair() {
  const ollama = mockOllama();
  const ollamaPort = await listen(ollama);
  const helper = createHelperServer({ ollamaHost: `http://127.0.0.1:${ollamaPort}` });
  const helperPort = await listen(helper);
  return { ollama, helper, base: `http://127.0.0.1:${helperPort}` };
}

test('proxy lists models from Ollama', async () => {
  const { ollama, helper, base } = await startPair();
  try {
    const res = await fetch(`${base}/api/ai/models`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.deepEqual(data.models.map((m) => m.name), ['llama3.2:latest', 'qwen2.5:7b']);
  } finally {
    await close(helper);
    await close(ollama);
  }
});

test('proxy streams chat tokens as NDJSON', async () => {
  const { ollama, helper, base } = await startPair();
  try {
    const res = await fetch(`${base}/api/ai`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'llama3.2:latest', messages: [{ role: 'user', content: 'hi' }] }),
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /application\/x-ndjson/);

    const text = await res.text();
    const lines = text.trim().split('\n').map((l) => JSON.parse(l));
    const full = lines.map((l) => l.message?.content || '').join('');
    assert.equal(full, 'Hello from Ollama');
    assert.ok(lines.at(-1).done);
  } finally {
    await close(helper);
    await close(ollama);
  }
});

test('proxy forwards Ollama errors with a helpful message', async () => {
  const { ollama, helper, base } = await startPair();
  try {
    const res = await fetch(`${base}/api/ai`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'missing-model', messages: [{ role: 'user', content: 'hi' }] }),
    });
    assert.equal(res.status, 502);
    const data = await res.json();
    assert.equal(data.error, 'ollama-error');
    assert.match(data.message, /missing-model/);
  } finally {
    await close(helper);
    await close(ollama);
  }
});

test('proxy reports Ollama-down instead of crashing', async () => {
  // Point at a port nothing listens on.
  const helper = createHelperServer({ ollamaHost: 'http://127.0.0.1:9' });
  const port = await listen(helper);
  try {
    const models = await fetch(`http://127.0.0.1:${port}/api/ai/models`);
    assert.equal(models.status, 503);
    const data = await models.json();
    assert.equal(data.error, 'ollama-unreachable');
    assert.match(data.message, /ollama pull/);

    const chat = await fetch(`http://127.0.0.1:${port}/api/ai`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
    });
    assert.equal(chat.status, 503);
  } finally {
    await close(helper);
  }
});

test('proxy rejects bad requests', async () => {
  const { ollama, helper, base } = await startPair();
  try {
    const noMessages = await fetch(`${base}/api/ai`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'llama3.2' }),
    });
    assert.equal(noMessages.status, 400);

    const badJson = await fetch(`${base}/api/ai`, { method: 'POST', body: 'not json' });
    assert.equal(badJson.status, 400);

    const unknownApi = await fetch(`${base}/api/nope`);
    assert.equal(unknownApi.status, 404);
  } finally {
    await close(helper);
    await close(ollama);
  }
});

test('serves the PWA manifest, icons, and the page link', async () => {
  const helper = createHelperServer({ ollamaHost: 'http://127.0.0.1:9' });
  const port = await listen(helper);
  const base = `http://127.0.0.1:${port}`;
  try {
    const manifest = await fetch(`${base}/manifest.webmanifest`);
    assert.equal(manifest.status, 200);
    assert.match(manifest.headers.get('content-type') || '', /manifest\+json/);
    const data = await manifest.json();
    assert.equal(data.short_name, 'Helper');
    assert.equal(data.display, 'standalone');
    assert.equal(data.theme_color, '#0d1117');
    assert.ok(Array.isArray(data.icons) && data.icons.length >= 3);

    const png192 = await fetch(`${base}/icon-192.png`);
    assert.equal(png192.status, 200);
    assert.equal(png192.headers.get('content-type'), 'image/png');

    const png512 = await fetch(`${base}/icon-512.png`);
    assert.equal(png512.status, 200);

    const svg = await fetch(`${base}/icon.svg`);
    assert.equal(svg.status, 200);
    assert.match(svg.headers.get('content-type') || '', /svg/);

    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
    assert.match(html, /name="theme-color"/);
  } finally {
    await close(helper);
  }
});
