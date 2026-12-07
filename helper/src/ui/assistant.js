import { el, mount, clear, toast } from './dom.js';
import { listModels, streamChat, toMessages, loadModel, saveModel, DEFAULT_MODEL } from '../ai.js';
import { buildSystemPrompt, starterPrompts } from '../prompt.js';
import { mdToHtml } from '../mdhtml.js';
import { getFramework } from '../frameworks/index.js';

const MAX_HISTORY = 12;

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

  const history = []; // {role, content}
  let panelOpen = false;
  let busy = false;
  let controller = null; // aborts the in-flight stream when Stop is pressed
  let models = null; // null = not checked yet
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
  const startersNode = el('div', { class: 'ai-starters' });
  const statusNode = el('div', { class: 'ai-status', hidden: true });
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
      saveModel(model);
    },
  });

  const panel = el(
    'section',
    { class: 'ai-panel', hidden: true, 'aria-label': 'Helper AI assistant' },
    el(
      'header',
      { class: 'ai-head' },
      el('strong', { text: '✨ Helper AI' }),
      contextChip,
      el('div', { class: 'ai-head-actions' }, modelSelect, expandBtn, clearBtn,
        el('button', { class: 'ai-close', type: 'button', 'aria-label': 'Close assistant', text: '×', onClick: () => togglePanel(false) }))
    ),
    statusNode,
    messagesNode,
    startersNode,
    el(
      'form',
      { class: 'ai-composer', onSubmit: (e) => { e.preventDefault(); send(); } },
      input,
      sendBtn
    )
  );

  const root = el('div', { class: 'ai-root' }, panel, hint, fab);
  document.body.append(root);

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
          body.append(
            el(
              'div',
              { class: 'ai-thinking', role: 'status', 'aria-label': 'Helper is thinking' },
              el('span', { class: 'ai-dot' }),
              el('span', { class: 'ai-dot' }),
              el('span', { class: 'ai-dot' })
            )
          );
        }
      }
    } else {
      bubble.append(el('div', { class: 'ai-msg-body', text: msg.content }));
    }
    return bubble;
  }

  function renderHistory(streamingMsg = null) {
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
    messagesNode.scrollTop = messagesNode.scrollHeight;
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

  function hideStatus() {
    statusNode.hidden = true;
    clear(statusNode);
  }

  // --- Model list ----------------------------------------------------------

  async function ensureModels() {
    if (models) return models;
    const res = await listModels();
    if (!res.ok) {
      models = [];
      showStatus(
        `${res.message}\n\nQuick setup:\n1. Install Ollama — https://ollama.com\n2. Pull a model:  ollama pull ${DEFAULT_MODEL}\n3. Reload this page.`,
        'error'
      );
      mount(modelSelect, el('option', { value: DEFAULT_MODEL, text: DEFAULT_MODEL }));
      modelSelect.disabled = true;
      return models;
    }
    models = res.models;
    if (!models.length) {
      showStatus(`Ollama is running but has no models. Run:  ollama pull ${DEFAULT_MODEL}`, 'warn');
    }
    const names = models.map((m) => m.name);
    if (!names.includes(model)) {
      model = names.includes(DEFAULT_MODEL) ? DEFAULT_MODEL : names[0] || DEFAULT_MODEL;
      saveModel(model);
    }
    mount(
      modelSelect,
      ...names.map((n) => el('option', { value: n, text: n, selected: n === model }))
    );
    if (models.length > 1) modelSelect.hidden = false;
    else modelSelect.hidden = true;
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

  async function send() {
    const text = input.value.trim();
    if (!text || busy) return;

    busy = true;
    setBusyUI(true);
    input.value = '';
    autoGrow();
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

    const system = buildSystemPrompt({ route, session, matches, insights });
    const messages = toMessages(system, history.slice(0, -1), text);

    const draft = { role: 'assistant', content: '' };
    renderHistory(draft);

    controller = new AbortController();
    try {
      const full = await streamChat({
        messages,
        model,
        signal: controller.signal,
        onToken: (delta) => {
          draft.content += delta;
          renderHistory(draft);
        },
      });
      draft.content = full || draft.content;
      history.push({ role: 'assistant', content: draft.content });
      while (history.length > MAX_HISTORY) history.shift();
      renderHistory();
    } catch (err) {
      if (err?.name === 'AbortError') {
        // Keep whatever the model already said — stopping is not an error.
        if (draft.content) {
          history.push({ role: 'assistant', content: draft.content });
          while (history.length > MAX_HISTORY) history.shift();
        }
        renderHistory();
        toast('Stopped.');
      } else {
        showStatus(String(err?.message || err), 'error');
        // Keep the user's question visible; restore it for an easy retry.
        renderHistory();
        input.value = text;
        autoGrow();
      }
    } finally {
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

  input.addEventListener('input', autoGrow);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });

  clearBtn.addEventListener('click', () => {
    history.length = 0;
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
      void ensureModels().then(() => {
        if (models?.length) hideStatus();
      });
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
