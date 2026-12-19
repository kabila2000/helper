import { el, mount, clear, toast, copyText, download } from './dom.js';
import {
  listModels, streamChat, toMessages, loadModel, saveModel, DEFAULT_MODEL,
  GROQ_DEFAULT_MODEL, WEBLLM_DEFAULT_MODEL, PROVIDERS, PROVIDER_LABELS,
  loadProvider, saveProvider, loadGroqKey, saveGroqKey, verifyGroqKey,
  resolveProvider, acknowledgeWebllm, webllmAcknowledged, unloadWebllm,
  loadTemperature, saveTemperature,
} from '../ai.js';
import { buildSystemPrompt, starterPrompts, followupPrompts, matchSlash } from '../prompt.js';
import { mdToHtml } from '../mdhtml.js';
import { getFramework } from '../frameworks/index.js';

const MAX_HISTORY = 12;
const CHAT_KEY = 'helper.ai.chat.v1';
const DEEP_KEY = 'helper.ai.deepThink';

/** Deep-think: slower, layered thinking + a prompt that rewards working it out. */
function loadDeep() {
  try {
    return globalThis.localStorage?.getItem(DEEP_KEY) === '1';
  } catch {
    return false;
  }
}

function saveDeep(on) {
  try {
    globalThis.localStorage?.setItem(DEEP_KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable — the toggle still works for this page view */
  }
}

/** Saves the conversation so a reload does not lose it (capped, best-effort). */
function saveChat(history) {
  try {
    // Keep only content — stats/followups are cheap to recompute, but skip them.
    const slim = history.slice(-MAX_HISTORY).map(({ role, content }) => ({ role, content }));
    globalThis.localStorage?.setItem(CHAT_KEY, JSON.stringify(slim));
  } catch {
    /* storage full or blocked — the chat just will not survive a reload */
  }
}

function loadChat() {
  try {
    const raw = globalThis.localStorage?.getItem(CHAT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content)
      .slice(-MAX_HISTORY);
  } catch {
    return [];
  }
}

/** Reads the current route out of the hash, without depending on the router. */
function currentRoute() {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [pathPart, queryPart] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean);
  const params = Object.fromEntries(new URLSearchParams(queryPart || ''));
  return {
    section: parts[0] || 'home',
    id: parts[0] === 'session' ? parts[1] : undefined,
    query: params.q || params.query || '',
  };
}

function currentContext(store) {
  const route = currentRoute();
  const session = route.section === 'session' ? store.get(route.id) : null;
  return { route, session };
}

/** Full-screen is the default; the choice persists across reloads. */
function loadFullscreen() {
  try {
    const stored = globalThis.localStorage?.getItem('helper.ai.fullscreen');
    return stored === null || stored === undefined ? true : stored === '1';
  } catch {
    return true;
  }
}

function saveFullscreen(on) {
  try {
    globalThis.localStorage?.setItem('helper.ai.fullscreen', on ? '1' : '0');
  } catch {
    /* storage unavailable — the choice just will not persist */
  }
}

/**
 * Mounts the floating AI helper (bottom-left) once for the app's lifetime.
 * Route changes are read lazily when the panel opens or a message is sent.
 */
export function mountAssistant(ctx) {
  const { store } = ctx;

  const history = loadChat(); // {role, content} — restored so a reload keeps the chat

  // Saved chats are slimmed to role+content; rebuild the follow-up chips for
  // the newest reply so a restored conversation is as usable as a fresh one.
  {
    const last = [...history].reverse().find((m) => m.role === 'assistant');
    if (last?.content) {
      const { route, session } = currentContext(store);
      last.followups = followupPrompts(route, session, last.content);
    }
  }
  let panelOpen = false;
  let busy = false;
  let controller = null; // aborts the in-flight stream when Stop is pressed
  let thinkTimer = null; // ticks the elapsed-seconds counter while waiting
  let thinkStart = 0;
  let thinkLabel = null; // current waiting-phase label node (rebuilt per render)
  let thinkElapsed = null; // current elapsed counter node
  let thinkRowReach = null; // pipeline row: reaching the model
  let thinkRowWait = null; // pipeline row: waiting for first words
  let deep = loadDeep(); // deep-think mode: slower phases + reasoning-first prompt
  let models = null; // null = not checked yet
  let providerSetting = loadProvider(); // 'auto' | 'ollama' | 'groq' | 'webllm'
  let activeProvider = null; // what 'auto' resolved to for the current list
  let model = loadModel();
  let fullscreen = false; // set by setFullscreen() below

  // --- Button + one-shot hint ---------------------------------------------
  const hint = el('div', { class: 'ai-hint', role: 'status', text: 'Need help? Tap me 💬' });
  const fab = el(
    'button',
    {
      class: 'ai-fab',
      type: 'button',
      'aria-label': 'Open Helper AI assistant',
      'aria-expanded': 'false',
      onClick: () => togglePanel(),
    },
    el('span', { class: 'ai-fab-icon', 'aria-hidden': 'true', text: '✨' })
  );

  // --- Panel ---------------------------------------------------------------
  const contextChip = el('span', { class: 'ai-context', text: '' });
  const messagesNode = el('div', { class: 'ai-messages', role: 'log', 'aria-live': 'polite' });
  // Shown when the reader scrolled up while the model is still writing.
  const newWordsPill = el('button', {
    class: 'ai-newwords',
    type: 'button',
    hidden: true,
    text: '↓ New words',
    onClick: () => {
      messagesNode.scrollTop = messagesNode.scrollHeight;
      newWordsPill.hidden = true;
    },
  });
  const startersNode = el('div', { class: 'ai-starters' });
  const statusNode = el('div', { class: 'ai-status', hidden: true });
  const slashNode = el('div', { class: 'ai-slash', hidden: true, role: 'listbox', 'aria-label': 'Slash commands' });
  let slashMatches = [];
  let slashIndex = 0;
  const input = el('textarea', {
    class: 'ai-input',
    rows: 1,
    placeholder: 'Ask anything about this problem… (Enter to send, Shift+Enter for a new line)',
    'aria-label': 'Message for Helper AI',
  });
  const sendBtn = el('button', {
    class: 'btn btn-primary btn-sm ai-send',
    type: 'submit',
    text: 'Send',
    onClick: (e) => {
      // While streaming this button means Stop, not Send.
      if (busy) {
        e.preventDefault();
        stop();
      }
    },
  });
  const clearBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Clear' });
  const deepBtn = el('button', {
    class: 'ai-deep',
    type: 'button',
    title: 'Deep think: slower, more careful answers',
    'aria-label': 'Toggle deep think mode',
    'aria-pressed': String(deep),
    text: '🧠',
    onClick: () => {
      deep = !deep;
      saveDeep(deep);
      syncDeepUI();
      toast(deep ? 'Deep think on — slower, more careful answers.' : 'Deep think off.');
    },
  });
  const exportBtn = el('button', {
    class: 'ai-export',
    type: 'button',
    title: 'Download this chat as Markdown',
    'aria-label': 'Download chat as Markdown',
    text: '⤓',
    onClick: () => exportChat(),
  });
  const inspectBtn = el('button', {
    class: 'ai-export',
    type: 'button',
    title: 'See exactly what the AI sees (context, rules, settings)',
    'aria-label': 'Inspect AI context',
    text: '👁',
    onClick: () => toggleInspect(),
  });
  const expandBtn = el('button', {
    class: 'ai-expand',
    type: 'button',
    title: 'Full screen',
    'aria-label': 'Full screen',
    'aria-pressed': 'false',
    text: '⛶',
    onClick: () => setFullscreen(!fullscreen),
  });
  const modelSelect = el('select', {
    class: 'ai-model',
    'aria-label': 'AI model',
    onChange: (e) => {
      model = e.target.value;
      saveModel(model, activeProvider || providerSetting);
    },
  });

  // --- Provider settings (⚙) ----------------------------------------------
  const providerSelect = el(
    'select',
    { class: 'ai-provider', 'aria-label': 'AI provider', onChange: (e) => onProviderChange(e.target.value) },
    ...PROVIDERS.map((p) => el('option', { value: p, text: PROVIDER_LABELS[p], selected: p === providerSetting }))
  );
  const keyInput = el('input', {
    class: 'ai-key',
    type: 'password',
    'aria-label': 'Groq API key',
    placeholder: 'groq_…',
    autocomplete: 'off',
    spellcheck: false,
    value: loadGroqKey(),
    onInput: (e) => saveGroqKey(e.target.value),
  });
  const keyRow = el(
    'div',
    { class: 'ai-key-row' },
    keyInput,
    el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Test', onClick: () => testKey() }),
    el('a', { class: 'ai-key-link', href: 'https://console.groq.com/keys', target: '_blank', rel: 'noopener', text: 'Get a free key ↗' })
  );
  const settingsHint = el('p', { class: 'ai-settings-hint', text: '' });
  const resolvedNote = el('span', { class: 'ai-settings-note', text: '' });

  // Creativity knob — 0 (focused) to 1.5 (wild), persisted per device.
  const tempValue = el('span', { class: 'ai-temp-value', text: loadTemperature().toFixed(1) });
  const tempInput = el('input', {
    class: 'ai-temp',
    type: 'range',
    min: '0',
    max: '1.5',
    step: '0.1',
    value: String(loadTemperature()),
    'aria-label': 'Answer creativity (temperature)',
    onInput: (e) => {
      const v = saveTemperature(e.target.value);
      tempValue.textContent = v.toFixed(1);
      tempValue.classList.toggle('ai-temp-hot', v >= 1.0);
    },
  });
  const tempRow = el(
    'div',
    { class: 'ai-settings-row' },
    el('span', { class: 'ai-settings-label', text: 'Creativity' }),
    tempInput,
    tempValue,
    el('span', {
      class: 'ai-settings-note',
      title: '0 = focused and factual · 0.7 = balanced · 1.5 = loose and surprising',
      text: 'focused → wild',
    })
  );

  const settingsRow = el(
    'div',
    { class: 'ai-settings', hidden: true },
    el('div', { class: 'ai-settings-row' },
      el('span', { class: 'ai-settings-label', text: 'Provider' }),
      providerSelect,
      resolvedNote
    ),
    keyRow,
    tempRow,
    settingsHint
  );
  const gearBtn = el('button', {
    class: 'ai-expand ai-gear',
    type: 'button',
    title: 'AI settings',
    'aria-label': 'AI settings',
    'aria-expanded': 'false',
    text: '⚙',
    onClick: () => toggleSettings(),
  });

  const panel = el(
    'section',
    { class: 'ai-panel', hidden: true, 'aria-label': 'Helper AI assistant' },
    el(
      'header',
      { class: 'ai-head' },
      el('strong', { text: '✨ Helper AI' }),
      contextChip,
      el('div', { class: 'ai-head-actions' }, gearBtn, modelSelect, inspectBtn, exportBtn, expandBtn, clearBtn,
        el('button', { class: 'ai-close', type: 'button', 'aria-label': 'Close assistant', text: '×', onClick: () => togglePanel(false) }))
    ),
    settingsRow,
    statusNode,
    el('div', { class: 'ai-msgwrap' }, messagesNode, newWordsPill),
    startersNode,
    slashNode,
    el(
      'form',
      { class: 'ai-composer', onSubmit: (e) => { e.preventDefault(); send(); } },
      input,
      deepBtn,
      sendBtn
    )
  );

  const root = el('div', { class: 'ai-root' }, panel, hint, fab);
  document.body.append(root);

  // --- Context inspector (👁) ----------------------------------------------
  // Shows the exact context, rules and settings the model receives.

  const inspectBody = el('div', { class: 'ai-inspect-body' });
  const inspectNode = el(
    'div',
    { class: 'ai-inspect', hidden: true, role: 'dialog', 'aria-label': 'What the AI sees' },
    el('div', { class: 'ai-inspect-head' },
      el('strong', { text: '👁 What the AI sees' }),
      el('button', {
        class: 'ai-close',
        type: 'button',
        'aria-label': 'Close inspector',
        text: '×',
        onClick: () => toggleInspect(false),
      })
    ),
    inspectBody
  );
  panel.append(inspectNode);

  function toggleInspect(force) {
    const show = force ?? inspectNode.hidden;
    inspectNode.hidden = !show;
    if (show) renderInspect();
  }

  async function renderInspect() {
    const { route, session } = currentContext(store);
    const insights = session
      ? getFramework(session.category)?.insights?.(session.answers, { session, matrix: session.matrix }) || []
      : [];
    const matches =
      session?.category === 'debugging' && session.answers?.actual
        ? (await import('../knowledge/index.js')).diagnose(session.answers.actual)
        : [];
    const system = buildSystemPrompt({ route, session, matches, insights }) +
      (deep ? '\n\n[Deep-think mode is ON for this reply.]' : '');

    const historyChars = history.reduce((n, m) => n + m.content.length, 0);
    const settings = [
      ['Provider', PROVIDER_LABELS[activeProvider || providerSetting] || providerSetting],
      ['Model', model],
      ['Creativity', loadTemperature().toFixed(1)],
      ['Deep think', deep ? 'ON' : 'off'],
      ['History', `${history.length} message${history.length === 1 ? '' : 's'} · ~${Math.round(historyChars / 4)} tok`],
      ['Problem', session ? `${session.title} (${session.category}, ${session.status})` : 'none open'],
    ];

    mount(
      inspectBody,
      el('div', { class: 'ai-inspect-grid' },
        ...settings.map(([k, v]) =>
          el('div', { class: 'ai-inspect-item' },
            el('span', { class: 'ai-inspect-k', text: k }),
            el('span', { class: 'ai-inspect-v', text: String(v) })
          )
        )
      ),
      el('p', { class: 'ai-inspect-label', text: 'System prompt sent with every message:' }),
      el('pre', { class: 'ai-inspect-pre', text: system })
    );
  }

  // Close the inspector with Esc (the panel Esc handler runs first for fullscreen).
  inspectNode.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    toggleInspect(false);
  });

  /** Reflects deep-think state on the button and the waiting animation. */
  function syncDeepUI() {
    deepBtn.classList.toggle('ai-deep-on', deep);
    deepBtn.setAttribute('aria-pressed', String(deep));
    deepBtn.title = deep
      ? 'Deep think is ON — slower, more careful answers (click to turn off)'
      : 'Deep think: slower, more careful answers';
    panel.classList.toggle('ai-deep-mode', deep);
  }
  syncDeepUI();

  // Scrolling back to the bottom yourself dismisses the pill.
  messagesNode.addEventListener('scroll', () => {
    if (
      messagesNode.scrollHeight - messagesNode.scrollTop - messagesNode.clientHeight < 80
    ) {
      newWordsPill.hidden = true;
    }
  });

  // --- Full screen ---------------------------------------------------------

  function setFullscreen(on) {
    fullscreen = !!on;
    saveFullscreen(fullscreen);
    panel.classList.toggle('ai-full', fullscreen);
    root.classList.toggle('ai-root-full', fullscreen);
    expandBtn.textContent = fullscreen ? '⤢' : '⛶';
    expandBtn.title = fullscreen ? 'Exit full screen' : 'Full screen';
    expandBtn.setAttribute('aria-label', expandBtn.title);
    expandBtn.setAttribute('aria-pressed', String(fullscreen));
  }

  // Full screen by default; restore the user's last choice if they changed it.
  setFullscreen(loadFullscreen());

  // Esc leaves full screen first, then closes the panel.
  panel.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (fullscreen) setFullscreen(false);
    else togglePanel(false);
  });

  // ⌘K (macOS) / Ctrl+K (elsewhere) toggles the assistant from anywhere.
  const isMac = /mac|iphone|ipad|ipod/i.test(globalThis.navigator?.platform || '');
  const shortcutLabel = isMac ? '⌘K' : 'Ctrl+K';
  fab.title = `Open assistant (${shortcutLabel})`;

  document.addEventListener('keydown', (e) => {
    if (e.key?.toLowerCase() !== 'k') return;
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    e.preventDefault();
    togglePanel();
  });

  // --- Rendering helpers ---------------------------------------------------

  function refreshContextChip() {
    const { session } = currentContext(store);
    if (session) {
      const fw = getFramework(session.category);
      contextChip.textContent = `${fw?.emoji || ''} ${fw?.label || session.category} · ${session.title}`.trim();
      contextChip.hidden = false;
    } else {
      contextChip.textContent = '';
      contextChip.hidden = true;
    }
  }

  function addMessage(role, content) {
    history.push({ role, content });
    while (history.length > MAX_HISTORY) history.shift();
    saveChat(history);
    renderHistory();
  }

  function messageNode(msg, streaming = false) {
    const bubble = el('div', { class: `ai-msg ai-msg-${msg.role}` });
    if (msg.role === 'assistant') {
      const body = el('div', { class: 'ai-msg-body', html: mdToHtml(msg.content) });
      bubble.append(body);
      if (streaming) {
        bubble.classList.add('ai-msg-streaming');
        if (!msg.content) {
          // Thinking: no tokens yet — three dots bounce until the reply starts.
          bubble.classList.add('ai-waiting');
          thinkLabel = el('span', { class: 'ai-think-label', text: 'Thinking…' });
          thinkElapsed = el('span', { class: 'ai-think-elapsed', text: '0s' });
          // Visible pipeline: each stage lights up as the request actually moves.
          thinkRowReach = el('span', { class: 'ai-pipe-row is-active', text: 'Reaching the model…' });
          thinkRowWait = el('span', { class: 'ai-pipe-row', text: 'Waiting for first words…' });
          body.append(
            el(
              'div',
              { class: 'ai-thinking', role: 'status', 'aria-label': 'Helper is thinking' },
              el('span', { class: 'ai-dot' }),
              el('span', { class: 'ai-dot' }),
              el('span', { class: 'ai-dot' }),
              thinkLabel,
              thinkElapsed
            ),
            el(
              'div',
              { class: 'ai-pipeline', 'aria-hidden': 'true' },
              el('span', { class: 'ai-pipe-row is-done', text: 'Context ready' }),
              thinkRowReach,
              thinkRowWait
            )
          );
        }
      } else if (msg.content) {
        bubble.append(assistantFooter(msg));
        // Contextual follow-up chips under the latest reply.
        const isLast = history.filter((m) => m.role === 'assistant').at(-1) === msg;
        if (isLast && msg.followups?.length) {
          bubble.append(
            el(
              'div',
              { class: 'ai-followups' },
              el('span', { class: 'ai-followups-label', text: 'Follow up:' }),
              ...msg.followups.map((f) =>
                el('button', {
                  class: 'chip ai-followup',
                  type: 'button',
                  text: f,
                  onClick: () => {
                    input.value = f;
                    send();
                  },
                })
              )
            )
          );
        }
      }
    } else {
      bubble.append(el('div', { class: 'ai-msg-body', text: msg.content }));
    }
    return bubble;
  }

  /** Copy / Regenerate controls + timing stats under a finished reply. */
  function assistantFooter(msg) {
    const isLast = history.filter((m) => m.role === 'assistant').at(-1) === msg;

    const copyBtn = el('button', {
      class: 'ai-msg-action',
      type: 'button',
      text: 'Copy',
      onClick: async () => {
        const ok = await copyText(msg.content);
        toast(ok ? 'Reply copied.' : 'Could not copy — your browser blocked it.', ok ? 'ok' : 'error');
      },
    });

    const regenBtn = isLast
      ? el('button', {
          class: 'ai-msg-action',
          type: 'button',
          text: '↻ Regenerate',
          title: 'Ask again with the same question',
          onClick: () => regenerate(),
        })
      : null;

    const stats = msg.stats
      ? el('span', {
          class: 'ai-msg-stats',
          title: `${msg.stats.tokens} approx. tokens`,
          text: `${msg.stats.seconds}s · ~${msg.stats.tokens} tok`,
        })
      : null;

    return el('div', { class: 'ai-msg-foot' }, copyBtn, regenBtn, stats);
  }

  /** Drops the last reply and re-asks the same question. */
  async function regenerate() {
    if (busy) return;
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].role === 'assistant') {
        history.splice(i, 1);
        break;
      }
    }
    saveChat(history);
    const lastUser = [...history].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    input.value = lastUser.content;
    await send(); // send() reuses the user turn already in history
  }

  /** Downloads the conversation as a Markdown file. */
  function exportChat() {
    if (!history.length) {
      toast('Nothing to export yet — start a chat first.', 'error');
      return;
    }
    const { session } = currentContext(store);
    const lines = [
      '# Helper AI chat',
      '',
      `Exported: ${new Date().toLocaleString()}`,
      session ? `Problem: ${session.title} (${session.category})` : 'Context: no open problem',
      '',
    ];
    for (const m of history) {
      lines.push(`## ${m.role === 'user' ? 'You' : 'Helper'}`, '', m.content, '');
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    download(`helper-ai-chat-${stamp}.md`, lines.join('\n'));
    toast('Chat exported as Markdown.');
  }

  function renderHistory(streamingMsg = null) {
    // Capture where the reader is before the DOM is rebuilt from scratch.
    const wasNearBottom =
      messagesNode.scrollHeight - messagesNode.scrollTop - messagesNode.clientHeight < 80;
    const prevScrollTop = messagesNode.scrollTop;

    clear(messagesNode);
    if (!history.length && !streamingMsg) {
      messagesNode.append(
        el('p', {
          class: 'ai-empty',
          text: 'I can see the problem you are working on. Ask for an explanation, a fix, a challenge, or a next step.',
        })
      );
    }
    for (const m of history) messagesNode.append(messageNode(m));
    if (streamingMsg) messagesNode.append(messageNode(streamingMsg, true));

    // Follow the stream only when the reader was already at (near) the bottom.
    // Scrolling up to read must not be yanked back down on every token —
    // or when the reply finally lands.
    if (wasNearBottom) {
      messagesNode.scrollTop = messagesNode.scrollHeight;
      newWordsPill.hidden = true;
    } else {
      messagesNode.scrollTop = prevScrollTop;
      newWordsPill.hidden = !streamingMsg;
    }
  }

  function renderStarters() {
    const { route, session } = currentContext(store);
    const prompts = starterPrompts(route, session);
    mount(
      startersNode,
      ...prompts.map((p) =>
        el('button', {
          class: 'chip ai-starter',
          type: 'button',
          text: p,
          onClick: () => {
            input.value = p;
            send();
          },
        })
      )
    );
  }

  function showStatus(text, tone = 'warn') {
    mount(statusNode, el('div', { class: `ai-status-box ai-status-${tone}` }, text));
    statusNode.hidden = false;
  }

  /** Status box with buttons — used for the one-time model download consent. */
  function showStatusActions(message, tone, ...actions) {
    mount(
      statusNode,
      el('div', { class: `ai-status-box ai-status-${tone}` },
        message,
        el('div', { class: 'ai-status-actions' }, actions))
    );
    statusNode.hidden = false;
  }

  function hideStatus() {
    statusNode.hidden = true;
    clear(statusNode);
  }

  // --- Provider settings ---------------------------------------------------

  function refreshSettings() {
    const usingKey = providerSetting === 'groq' || providerSetting === 'auto';
    keyRow.hidden = !usingKey;
    const savedKey = loadGroqKey();
    keyInput.value = savedKey;
    keyInput.placeholder = savedKey ? '•••••••• (saved in this browser)' : 'groq_…';
    settingsHint.textContent = {
      auto: 'Auto uses your local server if it is running, otherwise the Groq key, otherwise the model that runs in this browser.',
      ollama: 'Local Ollama answers through the server started with npm start.',
      groq: 'A free key from console.groq.com/keys (no card needed). It stays in this browser only.',
      webllm: 'Runs on your GPU inside this browser. First use downloads the model (about 1–2 GB).',
    }[providerSetting];
  }

  function toggleSettings(force) {
    const show = force ?? settingsRow.hidden;
    settingsRow.hidden = !show;
    gearBtn.setAttribute('aria-expanded', String(show));
    if (show) {
      refreshSettings();
      if (!keyRow.hidden) keyInput.focus();
    }
  }

  function onProviderChange(next) {
    saveProvider(next);
    providerSetting = next;
    providerSelect.value = next;
    models = null;
    activeProvider = null;
    modelSelect.disabled = false;
    if (next !== 'webllm') void unloadWebllm(); // give the GPU memory back
    refreshSettings();
    hideStatus();
    void ensureModels();
  }

  async function testKey() {
    const key = keyInput.value.trim();
    saveGroqKey(key);
    showStatus('Checking the key…', 'warn');
    const res = await verifyGroqKey(key);
    showStatus(res.message, res.ok ? 'ok' : 'error');
    if (res.ok) {
      models = null; // the live list may differ from the curated fallback
      void ensureModels();
    }
  }

  // --- Model list ----------------------------------------------------------

  async function ensureModels() {
    if (models) return models;
    const res = await listModels();
    activeProvider = res.provider || null;

    if (!res.ok) {
      models = [];
      showStatus(res.message, 'error');
      resolvedNote.textContent = ''; // no provider is actually answering yet
      mount(modelSelect, el('option', { value: loadModel(), text: loadModel() }));
      modelSelect.disabled = true;
      if (res.provider === 'groq') toggleSettings(true); // the key is what's missing
      return models;
    }

    modelSelect.disabled = false;
    models = res.models || [];
    resolvedNote.textContent = `Using: ${PROVIDER_LABELS[activeProvider] || activeProvider}`;

    if (!models.length) {
      showStatus(`Ollama is running but has no models. Run:  ollama pull ${DEFAULT_MODEL}`, 'warn');
    }

    const names = models.map((m) => m.name);
    const fallback =
      activeProvider === 'groq' ? GROQ_DEFAULT_MODEL
      : activeProvider === 'webllm' ? WEBLLM_DEFAULT_MODEL
      : DEFAULT_MODEL;
    const saved = loadModel(activeProvider);
    model = names.includes(saved) ? saved : names.includes(fallback) ? fallback : names[0] || fallback;
    saveModel(model, activeProvider);

    mount(
      modelSelect,
      ...models.map((m) => el('option', { value: m.name, text: m.label || m.name, selected: m.name === model }))
    );
    modelSelect.hidden = models.length <= 1;

    // Nothing is connected yet: say what will happen before the first message.
    if (activeProvider === 'webllm' && providerSetting === 'auto' && !webllmAcknowledged()) {
      showStatus(
        'No AI is connected yet — Helper will use the model that runs inside this browser (downloads about 1–2 GB once). Or paste a free Groq key in ⚙ settings.',
        'warn'
      );
    }
    return models;
  }

  // --- Sending -------------------------------------------------------------

  function setBusyUI(on) {
    sendBtn.textContent = on ? 'Stop' : 'Send';
    sendBtn.classList.toggle('is-stop', on);
    sendBtn.setAttribute('aria-label', on ? 'Stop generating' : 'Send message');
  }

  function stop() {
    controller?.abort();
  }

  // --- Thinking indicator ---------------------------------------------------
  // Phase labels change as the wait stretches on; the counter ticks live.
  // Deep-think mode uses slower, more deliberate phases.

  const THINK_PHASES = [
    [0, 'Thinking…'],
    [5, 'Reading the context…'],
    [12, 'Working through it…'],
    [25, 'Still on it — big question…'],
  ];

  const DEEP_PHASES = [
    [0, 'Thinking deeply…'],
    [8, 'Weighing the angles…'],
    [20, 'Checking it against your problem…'],
    [40, 'Reasoning it through, take your time…'],
    [70, 'Still thinking — quality over speed…'],
  ];

  function startThinking() {
    if (thinkTimer) clearInterval(thinkTimer);
    thinkStart = Date.now();
    const phases = deep ? DEEP_PHASES : THINK_PHASES;
    thinkTimer = setInterval(() => {
      if (!thinkElapsed?.isConnected) return;
      const secs = Math.round((Date.now() - thinkStart) / 1000);
      thinkElapsed.textContent = `${secs}s`;
      let label = phases[0][1];
      for (const [at, text] of phases) if (secs >= at) label = text;
      if (thinkLabel && thinkLabel.textContent !== label) thinkLabel.textContent = label;
    }, 400);
  }

  function stopThinking() {
    if (thinkTimer) clearInterval(thinkTimer);
    thinkTimer = null;
    thinkLabel = null;
    thinkElapsed = null;
    thinkRowReach = null;
    thinkRowWait = null;
  }

  /**
   * Advances the visible pipeline as the request really moves:
   * 'connecting' → 'thinking' → (first token removes the waiting state).
   */
  function pipelinePhase(phase) {
    if (phase === 'connecting' && thinkRowReach) {
      thinkRowReach.classList.add('is-active');
    } else if (phase === 'thinking') {
      thinkRowReach?.classList.remove('is-active');
      thinkRowReach?.classList.add('is-done');
      thinkRowWait?.classList.add('is-active');
    }
  }

  async function send() {
    const text = input.value.trim();
    if (!text || busy) return;

    // The in-browser model is a one-time ~1–2 GB download: consent first.
    const resolved = await resolveProvider();
    if (resolved === 'webllm' && !webllmAcknowledged()) {
      showStatusActions(
        'No AI is connected yet. The model that runs inside this browser downloads about 1–2 GB once, then keeps working offline.',
        'warn',
        el('button', {
          class: 'btn btn-primary btn-sm',
          type: 'button',
          text: 'Download & use it',
          onClick: () => {
            acknowledgeWebllm();
            hideStatus();
            send();
          },
        }),
        el('button', {
          class: 'btn btn-ghost btn-sm',
          type: 'button',
          text: 'Use a free Groq key',
          onClick: () => {
            onProviderChange('groq');
            toggleSettings(true);
          },
        })
      );
      return;
    }

    busy = true;
    setBusyUI(true);
    input.value = '';
    autoGrow();
    hideSlash();
    startersNode.hidden = true;
    hideStatus();
    // A retry of the same text reuses the turn already in history.
    if (!(history[history.length - 1]?.role === 'user' && history[history.length - 1].content === text)) {
      addMessage('user', text);
    } else {
      renderHistory();
    }

    const { route, session } = currentContext(store);
    const insights = session
      ? getFramework(session.category)?.insights?.(session.answers, { session, matrix: session.matrix }) || []
      : [];
    const matches =
      session?.category === 'debugging' && session.answers?.actual
        ? (await import('../knowledge/index.js')).diagnose(session.answers.actual)
        : [];

    const system = buildSystemPrompt({ route, session, matches, insights }) +
      (deep
        ? '\n\nDeep-think mode is ON: reason through the problem step by step before answering, show the key steps of that reasoning, and prefer a well-justified answer over a fast one.'
        : '');
    const messages = toMessages(system, history.slice(0, -1), text);

    const draft = { role: 'assistant', content: '' };
    renderHistory(draft);
    startThinking();
    const startedAt = Date.now();

    controller = new AbortController();
    let firstToken = false;
    try {
      const full = await streamChat({
        messages,
        model,
        provider: resolved,
        signal: controller.signal,
        onStatus: (msg, tone) => (msg ? showStatus(msg, tone || 'warn') : hideStatus()),
        onPhase: pipelinePhase,
        onToken: (delta) => {
          if (!firstToken) {
            firstToken = true;
            hideStatus(); // model finished loading — the first words are here
          }
          if (!draft.content) stopThinking(); // first token: thinking is over
          draft.content += delta;
          renderHistory(draft);
        },
      });
      draft.content = full || draft.content;
      const { route: r2, session: s2 } = currentContext(store);
      history.push({
        role: 'assistant',
        content: draft.content,
        followups: followupPrompts(r2, s2, draft.content),
        stats: {
          seconds: Math.max(0.1, (Date.now() - startedAt) / 1000).toFixed(1),
          tokens: Math.max(1, Math.round(draft.content.length / 4)),
        },
      });
      while (history.length > MAX_HISTORY) history.shift();
      saveChat(history);
      hideStatus();
      renderHistory();
    } catch (err) {
      if (err?.name === 'AbortError') {
        hideStatus(); // a stop during the model download leaves no stale progress
        // Keep whatever the model already said — stopping is not an error.
        if (draft.content) {
          const { route: r3, session: s3 } = currentContext(store);
          history.push({
            role: 'assistant',
            content: draft.content,
            followups: followupPrompts(r3, s3, draft.content),
          });
          while (history.length > MAX_HISTORY) history.shift();
          saveChat(history);
        }
        renderHistory();
        toast('Stopped.');
      } else if (draft.content) {
        // Interrupted mid-reply: keep the partial answer instead of losing it.
        const { route: r4, session: s4 } = currentContext(store);
        history.push({
          role: 'assistant',
          content: draft.content,
          followups: followupPrompts(r4, s4, draft.content),
          stats: {
            seconds: Math.max(0.1, (Date.now() - startedAt) / 1000).toFixed(1),
            tokens: Math.max(1, Math.round(draft.content.length / 4)),
          },
        });
        while (history.length > MAX_HISTORY) history.shift();
        saveChat(history);
        renderHistory();
        showStatus(`The connection dropped mid-reply. What was written is kept above.\n${String(err?.message || err)}`, 'warn');
      } else {
        // Nothing was written: offer a one-click retry with the question restored.
        showStatusActions(
          String(err?.message || err),
          'error',
          el('button', {
            class: 'btn btn-primary btn-sm',
            type: 'button',
            text: 'Try again',
            onClick: () => {
              hideStatus();
              input.value = text;
              autoGrow();
              send();
            },
          })
        );
        // Keep the user's question visible; restore it for an easy retry.
        renderHistory();
        input.value = text;
        autoGrow();
      }
    } finally {
      stopThinking();
      controller = null;
      busy = false;
      setBusyUI(false);
      input.focus();
    }
  }

  function autoGrow() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  }

  // --- Slash palette --------------------------------------------------------

  function renderSlash() {
    slashMatches = matchSlash(input.value);
    if (!slashMatches.length) return hideSlash();
    if (slashIndex >= slashMatches.length) slashIndex = 0;
    mount(
      slashNode,
      ...slashMatches.map((c, i) =>
        el('button', {
          class: `ai-slash-item${i === slashIndex ? ' is-active' : ''}`,
          type: 'button',
          role: 'option',
          'aria-selected': String(i === slashIndex),
          onClick: () => applySlash(c),
          onmouseenter: () => {
            slashIndex = i;
            syncSlashActive();
          },
        },
          el('code', { class: 'ai-slash-cmd', text: c.cmd }),
          el('span', { class: 'ai-slash-label', text: c.label })
        )
      )
    );
    slashNode.hidden = false;
  }

  function syncSlashActive() {
    [...slashNode.children].forEach((node, i) => {
      node.classList.toggle('is-active', i === slashIndex);
      node.setAttribute('aria-selected', String(i === slashIndex));
    });
  }

  function hideSlash() {
    slashNode.hidden = true;
    slashMatches = [];
    slashIndex = 0;
  }

  function applySlash(cmd) {
    input.value = cmd.prompt;
    hideSlash();
    autoGrow();
    input.focus();
    // Put the caret at the end so the user just keeps typing.
    const len = input.value.length;
    try {
      input.setSelectionRange(len, len);
    } catch {
      /* selection unsupported — caret stays where it is */
    }
  }

  input.addEventListener('input', () => {
    slashIndex = 0;
    renderSlash();
    autoGrow();
  });
  input.addEventListener('keydown', (e) => {
    const paletteOpen = !slashNode.hidden && slashMatches.length;
    if (paletteOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      slashIndex = (slashIndex + delta + slashMatches.length) % slashMatches.length;
      syncSlashActive();
      return;
    }
    if (paletteOpen && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      applySlash(slashMatches[slashIndex]);
      return;
    }
    if (paletteOpen && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // do not also exit fullscreen / close the panel
      hideSlash();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
      return;
    }
    // ↑ on an empty composer recalls your last question for editing.
    if (e.key === 'ArrowUp' && !input.value && !busy) {
      const lastUser = [...history].reverse().find((m) => m.role === 'user');
      if (!lastUser) return;
      e.preventDefault();
      recallForEdit(lastUser);
    }
  });

  /**
   * Pulls an earlier question back into the composer and trims it (and the
   * reply it produced) off the history, so re-sending does not duplicate it.
   */
  function recallForEdit(msg) {
    const i = history.lastIndexOf(msg);
    if (i === -1) return;
    history.splice(i);
    saveChat(history);
    renderHistory();
    input.value = msg.content;
    autoGrow();
    input.focus();
    toast('Editing your last question — press Enter to re-send.');
  }

  clearBtn.addEventListener('click', () => {
    history.length = 0;
    saveChat(history);
    renderHistory();
    renderStarters();
    startersNode.hidden = false;
    hideStatus();
    void ensureModels();
  });

  // --- Open/close ----------------------------------------------------------

  function togglePanel(force) {
    panelOpen = force ?? !panelOpen;
    panel.hidden = !panelOpen;
    fab.setAttribute('aria-expanded', String(panelOpen));
    document.body.classList.toggle('ai-open', panelOpen);
    root.classList.toggle('ai-panel-open', panelOpen);

    if (panelOpen) {
      hint.hidden = true;
      refreshContextChip();
      renderStarters();
      startersNode.hidden = history.length > 0;
      renderHistory();
      hideStatus();
      void ensureModels();
      input.focus();
    }
  }

  // Keep the panel honest when the user navigates while it's open.
  window.addEventListener('hashchange', () => {
    if (!panelOpen) return;
    refreshContextChip();
    if (!history.length) {
      renderStarters();
      startersNode.hidden = false;
    }
  });

  // Hint appears shortly after load, once per session.
  try {
    if (sessionStorage.getItem('helper.ai.hinted')) hint.hidden = true;
    else {
      sessionStorage.setItem('helper.ai.hinted', '1');
      setTimeout(() => {
        if (!panelOpen) hint.classList.add('ai-hint-in');
      }, 1200);
      setTimeout(() => {
        hint.hidden = true;
      }, 11_000);
    }
  } catch {
    setTimeout(() => hint.classList.add('ai-hint-in'), 1200);
  }

  hint.addEventListener('click', () => togglePanel(true));

  return { togglePanel, isOpen: () => panelOpen };
}
