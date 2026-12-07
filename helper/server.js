import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, normalize, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const PORT = Number(process.env.PORT || 5173);
const OLLAMA_HOST = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, '');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

function sendJson(res, status, obj) {
  send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8');
}

async function readBody(req, limit = 2_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('Request too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const OLLAMA_DOWN = {
  error: 'ollama-unreachable',
  message:
    'Ollama is not running. Install it from https://ollama.com, run `ollama serve`, then pull a model (e.g. `ollama pull llama3.2`).',
};

/** GET /api/ai/models — list locally available models, or 503 if Ollama is down. */
async function handleModels(res, ollamaHost = OLLAMA_HOST) {
  try {
    const upstream = await fetch(`${ollamaHost}/api/tags`, { signal: AbortSignal.timeout(4000) });
    const data = await upstream.json();
    const models = (data.models || []).map((m) => ({
      name: m.name,
      size: m.size,
      modified_at: m.modified_at,
    }));
    sendJson(res, 200, { models });
  } catch {
    sendJson(res, 503, OLLAMA_DOWN);
  }
}

/** POST /api/ai — stream a chat completion from Ollama as NDJSON. */
async function handleChat(req, res, ollamaHost = OLLAMA_HOST) {
  let payload;
  try {
    payload = JSON.parse((await readBody(req)) || '{}');
  } catch {
    sendJson(res, 400, { error: 'bad-json', message: 'Request body must be JSON.' });
    return;
  }

  const messages = Array.isArray(payload.messages) ? payload.messages : null;
  if (!messages?.length) {
    sendJson(res, 400, { error: 'bad-request', message: 'At least one message is required.' });
    return;
  }

  const body = {
    model: String(payload.model || 'llama3.2'),
    messages,
    stream: true,
    options: { temperature: payload.temperature ?? 0.7 },
  };

  let upstream;
  try {
    upstream = await fetch(`${ollamaHost}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(600_000),
    });
  } catch {
    sendJson(res, 503, OLLAMA_DOWN);
    return;
  }

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => '');
    sendJson(res, 502, {
      error: 'ollama-error',
      message: detail.slice(0, 500) || `Ollama responded ${upstream.status}.`,
    });
    return;
  }

  res.writeHead(200, {
    'content-type': 'application/x-ndjson; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
  });

  const reader = upstream.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(Buffer.from(value))) {
        await new Promise((r) => res.once('drain', r));
      }
    }
  } catch {
    // Client or upstream went away mid-stream; nothing left to do.
  } finally {
    res.end();
  }
}

/** Static file server + SPA shell + the Ollama AI proxy. */
export function createHelperServer({ ollamaHost = OLLAMA_HOST } = {}) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      let pathname = decodeURIComponent(url.pathname);

      // --- AI proxy ---------------------------------------------------------
      if (pathname === '/api/ai/models' && req.method === 'GET') {
        await handleModels(res, ollamaHost);
        return;
      }
      if (pathname === '/api/ai' && req.method === 'POST') {
        await handleChat(req, res, ollamaHost);
        return;
      }
      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'not-found', message: `No API at ${pathname}` });
        return;
      }

      // --- static files -----------------------------------------------------
      if (pathname.endsWith('/')) pathname += 'index.html';

      const filePath = resolve(join(ROOT, normalize(pathname)));
      if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
        send(res, 403, 'Forbidden');
        return;
      }

      try {
        const body = await readFile(filePath);
        send(res, 200, body, TYPES[extname(filePath).toLowerCase()] || 'application/octet-stream');
      } catch (err) {
        if (err.code === 'ENOENT' || err.code === 'EISDIR') {
          // Unknown path without a file extension -> serve the SPA shell.
          if (!extname(pathname)) {
            const shell = await readFile(join(ROOT, 'index.html'));
            send(res, 200, shell, TYPES['.html']);
            return;
          }
          send(res, 404, 'Not found');
          return;
        }
        throw err;
      }
    } catch (err) {
      if (!res.headersSent) send(res, 500, `Server error: ${err.message}`);
      else res.end();
    }
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  createHelperServer().listen(PORT, () => {
    console.log(`Helper running at http://localhost:${PORT}`);
    console.log(`AI proxy: ${OLLAMA_HOST} (${process.env.OLLAMA_HOST ? 'OLLAMA_HOST set' : 'default'})`);
  });
}
