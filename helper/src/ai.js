/**
 * Client for the Helper AI (a local Ollama model, proxied through server.js
 * so the browser never needs to know where Ollama runs).
 *
 * Pure request/streaming logic lives here; the chat UI is in ui/assistant.js.
 */

const MODELS_KEY = 'helper.ai.model';

/** Fallback used when the model list cannot be loaded or is empty. */
export const DEFAULT_MODEL = 'llama3.2';

export function loadModel() {
  try {
    return globalThis.localStorage?.getItem(MODELS_KEY) || DEFAULT_MODEL;
  } catch {
    return DEFAULT_MODEL;
  }
}

export function saveModel(name) {
  try {
    globalThis.localStorage?.setItem(MODELS_KEY, String(name || DEFAULT_MODEL));
  } catch {
    /* storage unavailable — the choice just will not persist */
  }
}

/**
 * Lists models installed in Ollama.
 * @returns {Promise<{ok: true, models: Array<{name: string}>} | {ok: false, message: string}>}
 */
export async function listModels() {
  try {
    const res = await fetch('/api/ai/models');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, message: data.message || 'AI is unavailable.' };
    return { ok: true, models: data.models || [] };
  } catch {
    return { ok: false, message: 'Could not reach the Helper server.' };
  }
}

/**
 * Streams one assistant reply.
 *
 * @param {object} opts
 * @param {Array<{role: string, content: string}>} opts.messages
 * @param {string} [opts.model]
 * @param {(delta: string) => void} [opts.onToken] called for every content chunk
 * @param {AbortSignal} [opts.signal]
 * @returns {Promise<string>} the full reply text
 * @throws {Error} with a human-readable message on failure
 */
export async function streamChat({ messages, model = loadModel(), onToken, signal } = {}) {
  let res;
  try {
    res = await fetch('/api/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages }),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('Could not reach the Helper server.');
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || `AI request failed (${res.status}).`);
  }
  if (!res.body) throw new Error('The server returned no stream.');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // Ollama emits newline-delimited JSON objects.
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let obj;
      try {
        obj = JSON.parse(line);
      } catch {
        continue; // tolerate partial/garbled lines
      }
      if (obj.error) throw new Error(String(obj.error));
      const delta = obj.message?.content;
      if (delta) {
        full += delta;
        onToken?.(delta);
      }
    }
  }
  return full;
}

/** Role/content pairs -> Ollama messages, dropping empties. */
export function toMessages(systemPrompt, history, userText) {
  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: String(systemPrompt) });
  for (const m of history || []) {
    if (m?.content && (m.role === 'user' || m.role === 'assistant')) {
      messages.push({ role: m.role, content: String(m.content) });
    }
  }
  messages.push({ role: 'user', content: String(userText) });
  return messages;
}
