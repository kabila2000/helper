/**
 * Client for the Helper AI.
 *
 * Three providers, picked automatically unless the assistant's settings say
 * otherwise:
 *
 *   ollama — the local server.js proxy (works while `npm start` runs)
 *   groq   — a free API key, called straight from the browser (CORS-open)
 *   webllm — a real model downloaded into the browser and run on the GPU
 *
 * Pure request/streaming logic lives here; the chat UI is in ui/assistant.js.
 */

const PROVIDER_KEY = 'helper.ai.provider';
const GROQ_KEY = 'helper.ai.groqKey';
const MODELS_KEY = 'helper.ai.model'; // ollama (unchanged key: keeps existing choices)
const GROQ_MODEL_KEY = 'helper.ai.groqModel';
const WEBLLM_MODEL_KEY = 'helper.ai.webllmModel';
const WEBLLM_ACK_KEY = 'helper.ai.webllmAck';
const TEMP_KEY = 'helper.ai.temperature';

/** 'auto' probes for a local server, then tries Groq, then the browser. */
export const PROVIDERS = ['auto', 'ollama', 'groq', 'webllm'];

export const PROVIDER_LABELS = {
  auto: 'Auto',
  ollama: 'Local Ollama',
  groq: 'Groq (free key)',
  webllm: 'In-browser (WebGPU)',
};

/** Fallback used when the model list cannot be loaded or is empty. */
export const DEFAULT_MODEL = 'llama3.2';
export const GROQ_DEFAULT_MODEL = 'llama-3.3-70b-versatile';
export const WEBLLM_DEFAULT_MODEL = 'Llama-3.2-3B-Instruct-q4f16_1-MLC';

const MODEL_KEYS = { ollama: MODELS_KEY, groq: GROQ_MODEL_KEY, webllm: WEBLLM_MODEL_KEY };
const DEFAULT_MODELS = { ollama: DEFAULT_MODEL, groq: GROQ_DEFAULT_MODEL, webllm: WEBLLM_DEFAULT_MODEL };

/** Used when Groq's model list cannot be fetched (offline, rate-limited). */
export const GROQ_FALLBACK_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-20b',
  'qwen/qwen3-32b',
];

/** Prebuilt models small enough to live in a browser tab (sizes are rough). */
export const WEBLLM_MODELS = [
  { name: WEBLLM_DEFAULT_MODEL, label: 'Llama 3.2 3B · balanced · ~1.7 GB' },
  { name: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B · fastest · ~0.7 GB' },
  { name: 'SmolLM3-3B-q4f16_1-MLC', label: 'SmolLM3 3B · ~1.7 GB' },
  { name: 'Qwen3.5-2B-q4f16_1-MLC', label: 'Qwen3.5 2B · ~1.2 GB' },
  { name: 'gemma-4-E2B-it-q4f16_1-MLC', label: 'Gemma 4 E2B · ~1.5 GB' },
];

const WEBLLM_URL = 'https://esm.run/@mlc-ai/web-llm';

// --- Storage ---------------------------------------------------------------

function read(key) {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    globalThis.localStorage?.setItem(key, String(value));
  } catch {
    /* storage unavailable — the choice just will not persist */
  }
}

export function loadProvider() {
  const stored = read(PROVIDER_KEY);
  return PROVIDERS.includes(stored) ? stored : 'auto';
}

export function saveProvider(provider) {
  write(PROVIDER_KEY, PROVIDERS.includes(provider) ? provider : 'auto');
}

export function loadGroqKey() {
  return read(GROQ_KEY) || '';
}

export function saveGroqKey(key) {
  write(GROQ_KEY, String(key || '').trim());
}

/** The in-browser model is a one-time ~1.7 GB download — consent once. */
export function webllmAcknowledged() {
  return read(WEBLLM_ACK_KEY) === '1';
}

export function acknowledgeWebllm() {
  write(WEBLLM_ACK_KEY, '1');
}

/** Models are stored per provider: each keeps its own last choice. */
export function loadModel(provider = loadProvider()) {
  const scope = MODEL_KEYS[provider] ? provider : 'ollama'; // 'auto' has no model of its own
  return read(MODEL_KEYS[scope]) || DEFAULT_MODELS[scope];
}

export function saveModel(name, provider = loadProvider()) {
  const scope = MODEL_KEYS[provider] ? provider : 'ollama';
  write(MODEL_KEYS[scope], name || DEFAULT_MODELS[scope]);
}

/** Creativity knob: 0 = deterministic, 1.5 = wild. Persisted across visits. */
export const DEFAULT_TEMPERATURE = 0.7;

export function loadTemperature() {
  const raw = read(TEMP_KEY);
  if (raw === null || raw === undefined || raw === '') return DEFAULT_TEMPERATURE;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 1.5 ? n : DEFAULT_TEMPERATURE;
}

export function saveTemperature(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1.5) return DEFAULT_TEMPERATURE;
  write(TEMP_KEY, n);
  return n;
}

// --- Token estimation -----------------------------------------------------
// Rough, provider-agnostic estimates (~4 chars per token). They power the
// context meter; exact counts differ per tokenizer but this is plenty for a
// "how full is my context?" gauge.

/** Approximate token count for a piece of text. */
export function estimateTokens(text) {
  return Math.max(0, Math.ceil(String(text ?? '').length / 4));
}

/** Approximate tokens across a chat history ({content} objects). */
export function historyTokens(history = []) {
  return history.reduce((n, m) => n + estimateTokens(m?.content), 0);
}

/** Working budget the meter measures against (fits every model we ship). */
export const CONTEXT_BUDGET = 4096;

/**
 * Total context in use: system prompt + conversation + a little framing slack.
 * @param {Array<{content: string}>} history
 * @param {string} [system] the system prompt sent with the next message
 */
export function contextTokens(history = [], system = '') {
  return estimateTokens(system) + historyTokens(history) + 32;
}

/**
 * Level for the meter: 'ok' | 'warn' (≥75%) | 'hot' (≥90% of the budget).
 * @param {number} tokens
 * @param {number} [budget]
 */
export function tokenLevel(tokens, budget = CONTEXT_BUDGET) {
  const ratio = budget > 0 ? tokens / budget : 0;
  if (ratio >= 0.9) return 'hot';
  if (ratio >= 0.75) return 'warn';
  return 'ok';
}

// --- Provider resolution ---------------------------------------------------

/** Asks the local server which Ollama models exist (works only under npm start). */
async function probeOllama() {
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
 * Resolves 'auto' at runtime: the local server wins if it answers, otherwise a
 * saved Groq key, otherwise the in-browser model. Explicit choices skip probes.
 * @returns {Promise<{provider: string, local: {ok: boolean, models?: Array}|null}>}
 */
async function pickProvider(wanted = loadProvider()) {
  if (wanted !== 'auto') return { provider: wanted, local: null };
  const local = await probeOllama();
  if (local.ok) return { provider: 'ollama', local };
  if (loadGroqKey()) return { provider: 'groq', local };
  return { provider: 'webllm', local };
}

/** Which provider will actually answer the next message. */
export async function resolveProvider(provider = loadProvider()) {
  return (await pickProvider(provider)).provider;
}

function ollamaHelp(message) {
  return `${message}\n\nQuick setup:\n1. Install Ollama — https://ollama.com\n2. Pull a model:  ollama pull ${DEFAULT_MODEL}\n3. Reload this page.`;
}

async function listGroqModels() {
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { authorization: `Bearer ${loadGroqKey()}` },
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      const ids = (data.data || []).map((m) => m.id).filter(Boolean);
      if (ids.length) return ids.map((name) => ({ name }));
    }
    // 401/429 fall through: the curated list keeps the UI usable, and the
    // chat itself reports a bad key with a clearer message.
  } catch {
    /* offline — the curated list still lets the UI work */
  }
  return GROQ_FALLBACK_MODELS.map((name) => ({ name }));
}

/**
 * Lists the models available from the active provider.
 * @returns {Promise<{ok: boolean, provider: string, models?: Array<{name: string, label?: string}>, message?: string}>}
 */
export async function listModels() {
  const { provider, local: probed } = await pickProvider();

  if (provider === 'ollama') {
    const local = probed || (await probeOllama());
    if (!local.ok) return { ok: false, provider, message: ollamaHelp(local.message) };
    return { ok: true, provider, models: local.models };
  }

  if (provider === 'groq') {
    if (!loadGroqKey()) {
      return {
        ok: false,
        provider,
        message: 'No Groq API key yet — paste a free one in settings. Get it at console.groq.com/keys (no card needed).',
      };
    }
    return { ok: true, provider, models: await listGroqModels() };
  }

  return { ok: true, provider, models: WEBLLM_MODELS.map((m) => ({ name: m.name, label: m.label })) };
}

/** Checks a key against Groq before the user relies on it. */
export async function verifyGroqKey(key = loadGroqKey()) {
  if (!key) return { ok: false, message: 'Paste a key first — get one free at console.groq.com/keys.' };
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { authorization: `Bearer ${key}` },
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      const count = (data.data || []).filter((m) => m?.id).length;
      return { ok: true, message: `Key works — ${count} models available.` };
    }
    if (res.status === 401) {
      return { ok: false, message: 'Groq said 401 — that key is not valid. Copy it again from console.groq.com/keys.' };
    }
    return { ok: false, message: `Groq responded ${res.status} — try again in a moment.` };
  } catch {
    return { ok: false, message: 'Could not reach Groq — check your connection.' };
  }
}

// --- Streaming -------------------------------------------------------------

/** Reads a text/event or NDJSON response body line by line. */
async function readLines(res, onLine) {
  if (!res.body) throw new Error('The server returned no stream.');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) onLine(line);
    }
  }
}

function abortError() {
  return new DOMException('Aborted', 'AbortError');
}

async function streamOllama({ messages, model, temperature, onToken, signal }) {
  let res;
  try {
    res = await fetch('/api/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages, temperature }),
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

  let full = '';
  await readLines(res, (line) => {
    // Ollama emits newline-delimited JSON objects.
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      return; // tolerate partial/garbled lines
    }
    if (obj.error) throw new Error(String(obj.error));
    const delta = obj.message?.content;
    if (delta) {
      full += delta;
      onToken?.(delta);
    }
  });
  return full;
}

async function streamGroq({ messages, model, temperature, onToken, signal }) {
  const key = loadGroqKey();
  if (!key) throw new Error('No Groq API key yet — open ⚙ settings and paste a free one (console.groq.com/keys).');

  let res;
  try {
    res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages, stream: true, temperature }),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('Could not reach Groq — check your connection.');
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('Groq rejected the API key (401). Copy it again in ⚙ settings.');
    if (res.status === 429) throw new Error('Groq rate limit reached (429) — wait a few seconds and retry.');
    throw new Error(data.error?.message || `Groq request failed (${res.status}).`);
  }

  let full = '';
  await readLines(res, (line) => {
    // Server-sent events: "data: {...}", ended by "data: [DONE]".
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let obj;
    try {
      obj = JSON.parse(payload);
    } catch {
      return;
    }
    const delta = obj.choices?.[0]?.delta?.content;
    if (delta) {
      full += delta;
      onToken?.(delta);
    }
  });
  return full;
}

// --- In-browser model (WebLLM) --------------------------------------------

let webllm = { module: null, engine: null, model: null, loading: null };

/** Frees the GPU memory held by a loaded model (called when switching away). */
export async function unloadWebllm() {
  const engine = webllm.engine;
  webllm = { ...webllm, engine: null, model: null };
  if (engine) {
    try {
      await engine.close();
    } catch {
      /* already gone */
    }
  }
}

/** Settles with AbortError as soon as the caller's signal fires. */
function abortRace(signal) {
  if (!signal) return new Promise(() => {}); // never settles: the load wins
  return new Promise((_, reject) => {
    if (signal.aborted) return reject(abortError());
    signal.addEventListener('abort', () => reject(abortError()), { once: true });
  });
}

async function webllmEngine(model, { onStatus, signal } = {}) {
  if (webllm.engine && webllm.model === model) return webllm.engine;

  // A load for this model is already running — join it instead of starting a
  // second download (Stop followed by a retry must not fetch the model twice).
  if (webllm.loading?.model === model) {
    return await Promise.race([webllm.loading.promise, abortRace(signal)]);
  }
  await unloadWebllm();

  if (!globalThis.navigator?.gpu) {
    throw new Error(
      'This browser has no WebGPU, so the in-browser model cannot run. Use a free Groq key instead, or open Helper in Chrome/Edge.'
    );
  }
  if (!webllm.module) {
    try {
      webllm.module = await import(WEBLLM_URL);
    } catch {
      throw new Error('Could not download the in-browser AI engine — check your connection.');
    }
  }

  onStatus?.(`Downloading ${model} into your browser — about 1–2 GB, once. Keep this tab open.`, 'warn');
  const promise = webllm.module.CreateMLCEngine(model, {
    initProgressCallback: (p) => {
      const pct = Math.round((p?.progress || 0) * 100);
      onStatus?.(`${p?.text || 'Loading model…'} ${pct}%`, 'warn');
    },
  });
  webllm.loading = { model, promise };
  promise.then(
    (engine) => {
      if (webllm.loading?.promise === promise) webllm = { ...webllm, engine, model, loading: null };
      else engine.close?.().catch(() => {}); // superseded by another model — free it
    },
    () => {
      if (webllm.loading?.promise === promise) webllm = { ...webllm, loading: null };
    }
  );

  try {
    const engine = await Promise.race([promise, abortRace(signal)]);
    onStatus?.(null); // loaded — the UI hides its progress box
    return engine;
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error(`Could not load ${model} in this browser (${String(err?.message || err)}). Try a smaller model or Groq.`);
  }
}

async function streamWebllm({ messages, model, onToken, signal, onStatus }) {
  const engine = await webllmEngine(model, { onStatus, signal });
  if (signal?.aborted) throw abortError();

  const stream = await engine.chat.completions.create({ messages, stream: true });
  let full = '';
  for await (const chunk of stream) {
    if (signal?.aborted) {
      engine.interruptGenerate?.();
      throw abortError();
    }
    const delta = chunk.choices?.[0]?.delta?.content || '';
    if (delta) {
      full += delta;
      onToken?.(delta);
    }
  }
  return full;
}

// --- Entry point -----------------------------------------------------------

/**
 * Streams one assistant reply from whichever provider is active.
 *
 * @param {object} opts
 * @param {Array<{role: string, content: string}>} opts.messages
 * @param {string} [opts.model]
 * @param {string} [opts.provider] already-resolved provider, to skip a probe
 * @param {(delta: string) => void} [opts.onToken] called for every content chunk
 * @param {(text: string|null, tone?: string) => void} [opts.onStatus] progress/errors (null hides)
 * @param {AbortSignal} [opts.signal]
 * @returns {Promise<string>} the full reply text
 * @throws {Error} with a human-readable message on failure
 */
export async function streamChat({ messages, model, provider, temperature, onToken, onStatus, signal } = {}) {
  const resolved = provider || (await resolveProvider());
  const chosen = model || loadModel(resolved);
  const temp = Number.isFinite(temperature) ? temperature : loadTemperature();

  if (resolved === 'groq') return streamGroq({ messages, model: chosen, temperature: temp, onToken, signal });
  if (resolved === 'webllm') return streamWebllm({ messages, model: chosen, temperature: temp, onToken, signal, onStatus });
  return streamOllama({ messages, model: chosen, temperature: temp, onToken, signal });
}

/** Role/content pairs -> chat messages, dropping empties. */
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
