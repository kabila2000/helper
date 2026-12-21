import { el, mount, clear, toast, copyText, download } from './dom.js';
import {
  listModels, streamChat, toMessages, loadModel, saveModel, DEFAULT_MODEL,
  GROQ_DEFAULT_MODEL, WEBLLM_DEFAULT_MODEL, PROVIDERS, PROVIDER_LABELS,
  loadProvider, saveProvider, loadGroqKey, saveGroqKey, verifyGroqKey,
  resolveProvider, acknowledgeWebllm, webllmAcknowledged, unloadWebllm,
  loadTemperature, saveTemperature,
  estimateTokens, contextTokens, tokenLevel, CONTEXT_BUDGET,
} from '../ai.js';
import { buildSystemPrompt, starterPrompts, followupPrompts, matchSlash, describeLocation, styleSuffix, nextStyle, styleInfo, contextChips, addPrompt, removePrompt } from '../prompt.js';
import { formatTime, SHORTCUTS, matchShortcut, nextIndex, summarizeChat, stripForSpeech, shouldAutoSend } from '../shortcuts.js';
import { migrateChats, activeChat, createChat, removeChat, insertChat, titleOf, splitOlder } from '../chats.js';
import { mdToHtml } from '../mdhtml.js';
import { getFramework } from '../frameworks/index.js';

const MAX_HISTORY = 12;
const CHATS_KEY = 'helper.ai.chats.v1'; // {v, activeId, chats:[{id,title,created,updated,messages}]}
const CHAT_KEY = 'helper.ai.chat.v1'; // legacy single-chat blob — migration source only

/** All conversations {v, activeId, chats}; set once by mountAssistant. */
let chatState = null;
const DEEP_KEY = 'helper.ai.deepThink';
const STYLE_KEY = 'helper.ai.style';
const PROMPTS_KEY = 'helper.ai.prompts.v1';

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

/** Answer style (balanced | concise | teacher) — persisted per browser. */
function loadStyle() {
  try {
    return globalThis.localStorage?.getItem(STYLE_KEY) || 'balanced';
  } catch {
    return 'balanced';
  }
}

function saveStyle(id) {
  try {
    globalThis.localStorage?.setItem(STYLE_KEY, id);
  } catch {
    /* storage unavailable — the style still works for this page view */
  }
}

/** The saved prompt library ([{id, text, ts}], newest first). */
function loadPrompts() {
  try {
    const raw = globalThis.localStorage?.getItem(PROMPTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p) => p && typeof p.id === 'string' && typeof p.text === 'string' && p.text);
  } catch {
    return [];
  }
}

function savePrompts(list) {
  try {
    globalThis.localStorage?.setItem(PROMPTS_KEY, JSON.stringify(list.slice(0, 50)));
  } catch {
    /* storage full or blocked — the library just will not survive a reload */
  }
}

/**
 * Persists every chat. `list` is the active chat's message array (usually
 * the live `history`) — it is written back, re-titled from its first
 * question, and stamped before the whole state is stored.
 */
function saveChat(list) {
  try {
    // Keep everything that carries meaning across a reload (stats/followups
    // for the last reply are cheap to recompute, so those stay ephemeral).
    const slim = list.slice(-MAX_HISTORY).map(({ role, content, ts, ctx, stats, feedback, feedbackNote }) => ({
      role, content, ts, ctx, stats, feedback, feedbackNote,
    }));
    const chat = activeChat(chatState);
    chat.messages = slim;
    chat.title = titleOf(slim);
    chat.updated = Date.now();
    persistChats();
  } catch {
    /* storage full or blocked — the chat just will not survive a reload */
  }
}

function persistChats() {
  try {
    globalThis.localStorage?.setItem(CHATS_KEY, JSON.stringify(chatState));
  } catch {
    /* storage full or blocked — chats just will not survive a reload */
  }
}

/** Loads the chat state, migrating the legacy single-chat blob if needed. */
function loadChats() {
  try {
    const raw = globalThis.localStorage?.getItem(CHATS_KEY);
    const legacyRaw = globalThis.localStorage?.getItem(CHAT_KEY);
    const legacy = legacyRaw ? JSON.parse(legacyRaw) : [];
    return migrateChats(raw ? JSON.parse(raw) : null, Array.isArray(legacy) ? legacy : []);
  } catch {
    return migrateChats(null, []);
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

  // All conversations live in chatState; `history` is the active chat's
  // message array (re-pointed when you switch chats).
  chatState = loadChats();
  persistChats(); // write the (possibly just-migrated) state once, up front
  let history = activeChat(chatState).messages;
  let showOlder = false; // compact history: reveal the hidden older messages?

  // Saved chats are slimmed to role+content; rebuild the follow-up chips for
  // the newest reply so a restored conversation is as usable as a fresh one.
  rebuildFollowups();
  let panelOpen = false;
  let busy = false;
  let controller = null; // aborts the in-flight stream when Stop is pressed
  let thinkTimer = null; // ticks the elapsed-seconds counter while waiting
  let thinkStart = 0;
  let thinkLabel = null; // current waiting-phase label node (rebuilt per render)
  let thinkElapsed = null; // current elapsed counter node
  let deep = loadDeep(); // deep-think mode: slower phases + reasoning-first prompt
  let style = loadStyle(); // answer style: balanced | concise | teacher
  let prompts = loadPrompts(); // saved prompt library (newest first)
  let findQuery = ''; // active find-in-chat query ('' = off)
  let findIndex = -1; // which match is current
  let findMarks = []; // the highlighted <mark> nodes
  let speakingMsg = null; // the reply currently being read aloud (if any)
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
    onClick: () => scrollToBottom(true),
  });
  // Always available while scrolled up (the pill only exists mid-stream).
  const jumpBtn = el('button', {
    class: 'ai-jump',
    type: 'button',
    hidden: true,
    text: '↓ Latest',
    title: 'Jump to the newest message',
    onClick: () => scrollToBottom(true),
  });
  // Live estimate of the context the next message will carry.
  const tokenBadge = el('button', {
    class: 'ai-tok',
    type: 'button',
    hidden: true,
    title: 'Estimated context size — click to inspect what the AI sees',
    text: '~0 tok',
    onClick: () => toggleInspect(true),
  });
  const startersNode = el('div', { class: 'ai-starters' });
  const statusNode = el('div', { class: 'ai-status', hidden: true });
  const slashNode = el('div', { class: 'ai-slash', hidden: true, role: 'listbox', 'aria-label': 'Slash commands' });
  let slashMatches = [];
  let slashIndex = 0;
  // Find-in-chat bar (lives directly under the header).
  const findInput = el('input', {
    class: 'ai-find-input',
    type: 'search',
    placeholder: 'Find in chat…',
    'aria-label': 'Find in chat',
  });
  const findCount = el('span', { class: 'ai-find-count', text: '' });
  const findPrev = el('button', {
    class: 'ai-find-nav', type: 'button', text: '↑', title: 'Previous match (Shift+Enter)',
    onClick: () => stepFind(-1),
  });
  const findNext = el('button', {
    class: 'ai-find-nav', type: 'button', text: '↓', title: 'Next match (Enter)',
    onClick: () => stepFind(1),
  });
  const findClose = el('button', {
    class: 'ai-find-nav', type: 'button', text: '×', title: 'Close find (Esc)',
    onClick: () => closeFind(),
  });
  const findBar = el('div', { class: 'ai-find', hidden: true }, findInput, findCount, findPrev, findNext, findClose);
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
  const styleBtn = el('button', {
    class: 'ai-style',
    type: 'button',
    'aria-label': 'Change answer style',
    text: '⚖',
    onClick: () => {
      style = nextStyle(style);
      saveStyle(style);
      syncStyleUI();
      const s = styleInfo(style);
      toast(`Answer style: ${s.label}.`);
    },
  });
  // --- Voice input (🎤) ------------------------------------------------------
  // Uses the Web Speech API where it exists (Chrome/Edge/Safari); elsewhere the
  // button stays disabled with an explanatory tooltip.
  const SpeechRec = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  let recording = false;
  let recognizer = null;
  let heardSpeech = false; // did this dictation session capture any words?
  let micWatchdog = null; // fires if listening yields no words (permission/hardware issues)
  const micBtn = el('button', {
    class: 'ai-mic',
    type: 'button',
    title: SpeechRec ? 'Dictate your question' : 'Voice input is not supported in this browser',
    'aria-label': 'Dictate your question',
    text: '🎤',
    onClick: () => toggleMic(),
  });
  if (!SpeechRec) micBtn.disabled = true;

  function toggleMic() {
    if (!SpeechRec) {
      toast('Voice input is not supported in this browser.', 'error');
      return;
    }
    if (recording) {
      recognizer?.stop();
      return;
    }
    try {
      recognizer = new SpeechRec();
      recognizer.lang = globalThis.navigator?.language || 'en-US';
      recognizer.interimResults = true;
      recognizer.continuous = false;
      recognizer.onresult = (e) => {
        let text = '';
        for (const r of e.results) text += r[0].transcript;
        input.value = text;
        heardSpeech = true;
        clearTimeout(micWatchdog); // words are flowing — the watchdog is done
        autoGrow();
      };
      recognizer.onerror = (e) => {
        stopMicUI();
        toast(
          e.error === 'not-allowed'
            ? 'Microphone permission was denied — allow it in your browser to dictate.'
            : `Voice input error: ${e.error}.`,
          'error'
        );
      };
      // Recognition ends when you stop talking (or hit the mic again) — that
      // is the cue to fire the question off without touching Send.
      recognizer.onend = () => {
        stopMicUI();
        if (shouldAutoSend({ heard: heardSpeech, text: input.value, busy })) {
          toast('Sent your question 🎤');
          void send();
        }
        heardSpeech = false;
      };
      recognizer.start();
      recording = true;
      micBtn.classList.add('is-recording');
      micBtn.title = 'Listening — click to stop';
      toast('Listening… speak now.');
      // Never listen forever in silence: if nothing arrives, say why.
      clearTimeout(micWatchdog);
      micWatchdog = setTimeout(() => {
        if (recording && !heardSpeech) {
          recognizer?.stop();
          toast(
            'No words heard — check that your microphone is allowed for this site, then try again.',
            'error'
          );
        }
      }, 8000);
    } catch (err) {
      toast(`Could not start voice input: ${String(err?.message || err)}`, 'error');
    }
  }

  function stopMicUI() {
    clearTimeout(micWatchdog);
    recording = false;
    micBtn.classList.remove('is-recording');
    micBtn.title = 'Dictate your question';
  }

  // --- Read aloud (🔊) ------------------------------------------------------
  // Uses the browser's speech synthesiser; replies are read in a clean,
  // markdown-stripped voice (see stripForSpeech).

  function canSpeak() {
    return typeof globalThis.speechSynthesis?.speak === 'function';
  }

  function stopSpeak() {
    if (!canSpeak()) return;
    try {
      globalThis.speechSynthesis.cancel();
    } catch {
      /* synthesiser already idle */
    }
    if (speakingMsg) speakingMsg.speaking = false;
    speakingMsg = null;
    document.querySelectorAll('.ai-speak.is-on').forEach((b) => {
      b.classList.remove('is-on');
      b.textContent = '🔊';
      b.title = 'Read aloud';
    });
  }

  function toggleSpeak(msg, btn) {
    if (!canSpeak()) {
      toast('Read-aloud is not supported in this browser.', 'error');
      return;
    }
    const wasSame = speakingMsg === msg;
    stopSpeak();
    if (wasSame) return; // second press = stop

    const text = stripForSpeech(msg.content);
    if (!text) return;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = globalThis.navigator?.language || 'en-US';
    utter.onend = () => {
      if (speakingMsg === msg) stopSpeak();
    };
    utter.onerror = () => stopSpeak();
    speakingMsg = msg;
    if (btn) {
      btn.classList.add('is-on');
      btn.textContent = '🔇';
      btn.title = 'Stop reading';
    }
    globalThis.speechSynthesis.speak(utter);
  }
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
  const helpBtn = el('button', {
    class: 'ai-export',
    type: 'button',
    title: 'Keyboard shortcuts (?)',
    'aria-label': 'Keyboard shortcuts',
    text: '?',
    onClick: () => toggleHelp(),
  });
  const findBtn = el('button', {
    class: 'ai-export',
    type: 'button',
    title: 'Find in this chat',
    'aria-label': 'Find in chat',
    text: '🔍',
    onClick: () => (findBar.hidden ? openFind() : closeFind()),
  });
  const libBtn = el('button', {
    class: 'ai-export',
    type: 'button',
    title: 'Prompt library — saved questions you can reuse',
    'aria-label': 'Open prompt library',
    text: '⭐',
    onClick: () => toggleLibrary(),
  });
  const statsBtn = el('button', {
    class: 'ai-export',
    type: 'button',
    title: 'Chat usage stats',
    'aria-label': 'Chat usage stats',
    text: '📊',
    onClick: () => toggleStats(),
  });
  const chatsBtn = el('button', {
    class: 'ai-export',
    type: 'button',
    title: 'Your chats — switch, continue or start a new one',
    'aria-label': 'Your chats',
    text: '💬',
    onClick: () => toggleChats(),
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
      tokenBadge,
      el('div', { class: 'ai-head-actions' }, gearBtn, helpBtn, chatsBtn, findBtn, libBtn, statsBtn, modelSelect, inspectBtn, exportBtn, expandBtn, clearBtn,
        el('button', { class: 'ai-close', type: 'button', 'aria-label': 'Close assistant', text: '×', onClick: () => togglePanel(false) }))
    ),
    findBar,
    settingsRow,
    statusNode,
    el('div', { class: 'ai-msgwrap' }, messagesNode, newWordsPill, jumpBtn),
    startersNode,
    slashNode,
    el(
      'form',
      { class: 'ai-composer', onSubmit: (e) => { e.preventDefault(); send(); } },
      input,
      micBtn,
      styleBtn,
      deepBtn,
      sendBtn
    )
  );

  const root = el('div', { class: 'ai-root' }, panel, hint, fab);
  document.body.append(root);

  /** Reflects the answer style on the cycle button. */
  function syncStyleUI() {
    const s = styleInfo(style);
    styleBtn.textContent = s.emoji;
    styleBtn.title = `Answer style: ${s.label} — click to change`;
    styleBtn.classList.toggle('ai-style-on', style !== 'balanced');
  }
  syncStyleUI();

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

  /** Hides every panel overlay — openers call this before showing themselves. */
  function closeOverlays() {
    inspectNode.hidden = true;
    helpNode.hidden = true;
    libraryNode.hidden = true;
    statsNode.hidden = true;
    chatsNode.hidden = true;
  }

  function toggleInspect(force) {
    const show = force ?? inspectNode.hidden;
    closeOverlays(); // one overlay at a time
    if (show) {
      inspectNode.hidden = false;
      renderInspect();
    }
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
      ['Answer style', styleInfo(style).label],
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

  // --- Shortcuts overlay (?) -------------------------------------------------
  // Reuses the inspector's overlay styling; opened by the header ? button,
  // the ? key (when not typing), and documented in SHORTCUTS so the list and
  // the real bindings can never drift apart.

  const helpNode = el(
    'div',
    { class: 'ai-inspect ai-help', hidden: true, role: 'dialog', 'aria-label': 'Keyboard shortcuts' },
    el(
      'div',
      { class: 'ai-inspect-head' },
      el('strong', { text: '⌨ Keyboard shortcuts' }),
      el('button', {
        class: 'ai-close',
        type: 'button',
        'aria-label': 'Close shortcuts',
        text: '×',
        onClick: () => toggleHelp(false),
      })
    ),
    el(
      'div',
      { class: 'ai-inspect-body' },
      ...SHORTCUTS.map((s) =>
        el(
          'div',
          { class: 'ai-help-row' },
          el('kbd', { class: 'ai-help-keys', text: s.keys }),
          el('span', { class: 'ai-help-what', text: s.what })
        )
      )
    )
  );
  panel.append(helpNode);

  function toggleHelp(force) {
    const show = force ?? helpNode.hidden;
    closeOverlays(); // one overlay at a time
    if (show) {
      helpNode.hidden = false;
      helpNode.querySelector('.ai-close')?.focus();
    }
  }

  helpNode.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    toggleHelp(false);
  });

  // --- Prompt library (⭐) ---------------------------------------------------
  // Saved questions you can re-send later. ⭐ on any question files it away;
  // the header ⭐ opens the library (use / delete / save the current draft).

  const libBody = el('div', { class: 'ai-inspect-body' });
  const libraryNode = el(
    'div',
    { class: 'ai-inspect ai-library', hidden: true, role: 'dialog', 'aria-label': 'Prompt library' },
    el(
      'div',
      { class: 'ai-inspect-head' },
      el('strong', { text: '⭐ Prompt library' }),
      el('button', {
        class: 'ai-close',
        type: 'button',
        'aria-label': 'Close prompt library',
        text: '×',
        onClick: () => toggleLibrary(false),
      })
    ),
    libBody
  );
  panel.append(libraryNode);

  function renderLibrary() {
    const draft = input.value.trim();
    const rows = prompts.map((p) =>
      el(
        'div',
        { class: 'ai-lib-row' },
        el('button', {
          class: 'ai-lib-text',
          type: 'button',
          text: p.text,
          title: 'Use this prompt',
          onClick: () => {
            input.value = p.text;
            autoGrow();
            toggleLibrary(false);
            input.focus();
          },
        }),
        el('button', {
          class: 'ai-lib-del',
          type: 'button',
          text: '🗑',
          title: 'Remove from library',
          'aria-label': 'Remove this prompt from the library',
          onClick: () => {
            prompts = removePrompt(prompts, p.id);
            savePrompts(prompts);
            renderLibrary();
          },
        })
      )
    );
    mount(
      libBody,
      ...(prompts.length
        ? rows
        : [
            el('p', {
              class: 'ai-lib-empty',
              text: 'No saved prompts yet — hit ⭐ on any question you ask, or save your draft below.',
            }),
          ]),
      ...(draft
        ? [
            el(
              'div',
              { class: 'ai-lib-actions' },
              el('button', {
                class: 'btn btn-primary btn-sm',
                type: 'button',
                text: `⭐ Save “${draft.slice(0, 40)}${draft.length > 40 ? '…' : ''}”`,
                onClick: () => savePrompt(draft),
              })
            ),
          ]
        : [])
    );
  }

  function toggleLibrary(force) {
    const show = force ?? libraryNode.hidden;
    closeOverlays(); // one overlay at a time
    if (show) {
      libraryNode.hidden = false;
      renderLibrary();
      libraryNode.querySelector('.ai-close')?.focus();
    }
  }

  libraryNode.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    toggleLibrary(false);
  });

  function savePrompt(text) {
    const t = String(text || '').trim();
    if (!t) return;
    const existed = prompts.some((p) => p.text === t);
    prompts = addPrompt(prompts, t);
    savePrompts(prompts);
    toast(existed ? 'Already in your prompt library ⭐' : 'Saved to your prompt library ⭐');
    if (!libraryNode.hidden) renderLibrary();
  }

  // --- Multiple chats (💬) ---------------------------------------------------
  // Every conversation is kept separately; the active chat's messages are the
  // live `history`. New chat / switch / delete-with-undo all live here.

  const chatsBody = el('div', { class: 'ai-inspect-body' });
  const chatsNode = el(
    'div',
    { class: 'ai-inspect ai-chats', hidden: true, role: 'dialog', 'aria-label': 'Your chats' },
    el(
      'div',
      { class: 'ai-inspect-head' },
      el('strong', { text: '💬 Chats' }),
      el('button', {
        class: 'ai-close',
        type: 'button',
        'aria-label': 'Close chats',
        text: '×',
        onClick: () => toggleChats(false),
      })
    ),
    chatsBody
  );
  panel.append(chatsNode);

  /** "3 msg · 14:05" (time today, date otherwise). */
  function chatMeta(chat) {
    const when = new Date(chat.updated);
    const stamp =
      new Date().toDateString() === when.toDateString()
        ? when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
        : when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return `${chat.messages.length} msg · ${stamp}`;
  }

  function renderChats() {
    const rows = chatState.chats.map((chat, index) =>
      el(
        'div',
        { class: `ai-chat-row${chat.id === chatState.activeId ? ' is-active' : ''}` },
        el(
          'button',
          { class: 'ai-chat-pick', type: 'button', title: 'Open this chat', onClick: () => switchChat(chat.id) },
          el('span', { class: 'ai-chat-title', text: chat.title }),
          el('span', { class: 'ai-chat-meta', text: chatMeta(chat) })
        ),
        el('button', {
          class: 'ai-lib-del',
          type: 'button',
          text: '🗑',
          title: 'Delete this chat',
          'aria-label': 'Delete this chat',
          onClick: () => deleteChat(chat, index),
        })
      )
    );
    mount(
      chatsBody,
      el(
        'div',
        { class: 'ai-lib-actions' },
        el('button', {
          class: 'btn btn-primary btn-sm',
          type: 'button',
          text: '+ New chat',
          onClick: () => startNewChat(),
        })
      ),
      ...(rows.length ? rows : [el('p', { class: 'ai-lib-empty', text: 'No chats yet.' })])
    );
  }

  /** Rebuilds follow-up chips for the newest reply of the live history. */
  function rebuildFollowups() {
    const last = [...history].reverse().find((m) => m.role === 'assistant');
    if (!last?.content) return;
    const { route, session } = currentContext(store);
    last.followups = followupPrompts(route, session, last.content);
  }

  /** Points `history` at a chat and redraws the whole panel around it. */
  function activateChat() {
    history = activeChat(chatState).messages;
    showOlder = false;
    rebuildFollowups();
    renderHistory();
    renderStarters();
    startersNode.hidden = history.length > 0;
    hideStatus();
  }

  function switchChat(id) {
    if (id === chatState.activeId) {
      toggleChats(false);
      return;
    }
    saveChat(history); // flush the chat we are leaving
    chatState = { ...chatState, activeId: id };
    persistChats();
    activateChat();
    toggleChats(false);
    input.focus();
  }

  function startNewChat() {
    saveChat(history);
    // Storage stays bounded: creating beyond 20 chats retires the least
    // recently used one (never the chat you are leaving).
    if (chatState.chats.length >= 20) {
      const victim = chatState.chats
        .filter((c) => c.id !== chatState.activeId)
        .sort((a, b) => a.updated - b.updated)[0];
      if (victim) chatState = removeChat(chatState, victim.id);
    }
    const chat = createChat([]);
    chatState = { ...chatState, chats: [chat, ...chatState.chats], activeId: chat.id };
    persistChats();
    activateChat();
    toggleChats(false);
    input.focus();
  }

  function deleteChat(chat, index) {
    const after = removeChat(chatState, chat.id);
    if (after === chatState) {
      toast('Keep at least one chat.', 'error');
      return;
    }
    const wasActive = chatState.activeId === chat.id;
    chatState = after;
    if (wasActive) history = activeChat(chatState).messages;
    persistChats();
    renderChats();
    renderHistory();
    renderStarters();
    startersNode.hidden = history.length > 0;
    toast(`Deleted “${chat.title}”.`, 'ok', {
      label: 'Undo',
      onClick: () => {
        chatState = insertChat(chatState, chat, index);
        persistChats(); // the restore must survive a reload too
        activateChat();
        renderChats();
        toast('Chat restored.');
      },
    });
  }

  function toggleChats(force) {
    const show = force ?? chatsNode.hidden;
    closeOverlays(); // one overlay at a time
    if (show) {
      chatsNode.hidden = false;
      renderChats();
      chatsNode.querySelector('.ai-close')?.focus();
    }
  }

  chatsNode.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    toggleChats(false);
  });

  // --- Usage stats (📊) ------------------------------------------------------
  // A quick pulse-check of the conversation: volume, speed, tokens, feedback.

  const statsBody = el('div', { class: 'ai-inspect-body' });
  const statsNode = el(
    'div',
    { class: 'ai-inspect ai-stats', hidden: true, role: 'dialog', 'aria-label': 'Chat usage stats' },
    el(
      'div',
      { class: 'ai-inspect-head' },
      el('strong', { text: '📊 Chat stats' }),
      el('button', {
        class: 'ai-close',
        type: 'button',
        'aria-label': 'Close stats',
        text: '×',
        onClick: () => toggleStats(false),
      })
    ),
    statsBody
  );
  panel.append(statsNode);

  function renderStats() {
    const s = summarizeChat(history);
    const rows = [
      ['Questions you asked', String(s.questions)],
      ['Replies received', String(s.replies)],
      ['Average reply time', s.avgSeconds === null ? '—' : `${s.avgSeconds}s`],
      ['Approx. tokens replied', `~${s.totalTokens}`],
      ['Feedback', `${s.up} 👍 · ${s.down} 👎${s.noted ? ` · ${s.noted} noted` : ''}`],
      ['Saved prompts', String(prompts.length)],
      ['Answer style', styleInfo(style).label],
      ['Deep think', deep ? 'ON' : 'off'],
      ['History size', `${history.length} / ${MAX_HISTORY}`],
    ];
    mount(
      statsBody,
      ...rows.map(([k, v]) =>
        el(
          'div',
          { class: 'ai-help-row' },
          el('span', { class: 'ai-help-what', text: k }),
          el('strong', { class: 'ai-stat-v', text: v })
        )
      )
    );
  }

  function toggleStats(force) {
    const show = force ?? statsNode.hidden;
    closeOverlays(); // one overlay at a time
    if (show) {
      statsNode.hidden = false;
      renderStats();
      statsNode.querySelector('.ai-close')?.focus();
    }
  }

  statsNode.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    toggleStats(false);
  });

  // --- Find in chat (🔍) -----------------------------------------------------

  function openFind() {
    findBar.hidden = false;
    findInput.focus();
    findInput.select();
  }

  function closeFind() {
    findBar.hidden = true;
    findInput.value = '';
    findQuery = '';
    findIndex = -1;
    renderHistory(); // rebuilds without the highlights
    input.focus();
  }

  /**
   * Highlights every occurrence of `q` in the rendered messages and keeps
   * findMarks/findIndex in sync. jump:false refreshes highlights in place
   * (used after a re-render) without moving the reader.
   */
  function applyFind(q, { jump = true } = {}) {
    findQuery = q;
    findMarks = [];
    if (!q) {
      findCount.textContent = '';
      findPrev.disabled = findNext.disabled = true;
      return;
    }
    const walker = document.createTreeWalker(messagesNode, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const lowerQ = q.toLowerCase();
    for (const node of nodes) {
      const raw = node.nodeValue;
      const lower = raw.toLowerCase();
      let i = lower.indexOf(lowerQ);
      if (i === -1) continue;
      const frag = document.createDocumentFragment();
      let last = 0;
      while (i !== -1) {
        if (i > last) frag.append(raw.slice(last, i));
        const mark = document.createElement('mark');
        mark.className = 'ai-find-mark';
        mark.textContent = raw.slice(i, i + q.length);
        frag.append(mark);
        findMarks.push(mark);
        last = i + q.length;
        i = lower.indexOf(lowerQ, last);
      }
      if (last < raw.length) frag.append(raw.slice(last));
      node.parentNode.replaceChild(frag, node);
    }
    if (findIndex < 0 || findIndex >= findMarks.length) findIndex = findMarks.length ? 0 : -1;
    if (jump && findIndex >= 0) scrollToMatch(findIndex);
    syncFindUI();
  }

  function syncFindUI() {
    findCount.textContent = findMarks.length ? `${findIndex + 1} / ${findMarks.length}` : findQuery ? '0 / 0' : '';
    findPrev.disabled = findNext.disabled = !findMarks.length;
    findMarks.forEach((m, i) => m.classList.toggle('is-current', i === findIndex));
  }

  function stepFind(delta) {
    if (!findMarks.length) return;
    findIndex = nextIndex(findIndex, findMarks.length, delta);
    scrollToMatch(findIndex);
    syncFindUI();
  }

  function scrollToMatch(i) {
    const mark = findMarks[i];
    if (!mark) return;
    const mRect = messagesNode.getBoundingClientRect();
    const kRect = mark.getBoundingClientRect();
    messagesNode.scrollTop += kRect.top - mRect.top - mRect.height / 2 + kRect.height / 2;
  }

  findInput.addEventListener('input', () => {
    findIndex = -1;
    applyFind(findInput.value.trim(), { jump: true });
  });

  findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      stepFind(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // do not also exit fullscreen / close the panel
      closeFind();
    }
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

  // --- Scroll helpers ------------------------------------------------------
  const nearBottom = () =>
    messagesNode.scrollHeight - messagesNode.scrollTop - messagesNode.clientHeight < 80;

  function scrollToBottom(smooth = false) {
    messagesNode.scrollTo({ top: messagesNode.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    newWordsPill.hidden = true;
    jumpBtn.hidden = true;
  }

  /** The jump button mirrors the scroll position; the pill only exists mid-stream. */
  function syncJump() {
    jumpBtn.hidden = nearBottom();
  }

  // Scrolling back to the bottom yourself dismisses the pill and jump button.
  messagesNode.addEventListener('scroll', () => {
    if (nearBottom()) {
      newWordsPill.hidden = true;
      jumpBtn.hidden = true;
    } else {
      jumpBtn.hidden = false;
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
    const target = e.target;
    const inText = /input|textarea|select/i.test(target?.tagName || '') || target?.isContentEditable;
    const action = matchShortcut(e, { typing: inText, composer: target === input });
    if (!action) return;
    if (action === 'toggle') {
      e.preventDefault();
      togglePanel();
      return;
    }
    if (panel.hidden) return; // the rest only apply with the panel open
    if (action === 'help') {
      e.preventDefault();
      toggleHelp();
    } else if (action === 'regen') {
      e.preventDefault();
      if (!busy) regenerate();
    } else if (action === 'copy') {
      e.preventDefault();
      void copyLastReply();
    }
  });

  /** Copies the newest reply to the clipboard (Alt+C). */
  async function copyLastReply() {
    const last = [...history].reverse().find((m) => m.role === 'assistant' && m.content);
    if (!last) {
      toast('No reply to copy yet.', 'error');
      return;
    }
    const ok = await copyText(last.content);
    toast(ok ? 'Reply copied.' : 'Could not copy — your browser blocked it.', ok ? 'ok' : 'error');
  }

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

  function addMessage(role, content, ctx) {
    history.push({ role, content, ts: Date.now(), ...(ctx ? { ctx } : {}) });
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
          body.append(
            el(
              'div',
              { class: 'ai-thinking', role: 'status', 'aria-label': 'Helper is thinking' },
              el('span', { class: 'ai-dot' }),
              el('span', { class: 'ai-dot' }),
              el('span', { class: 'ai-dot' }),
              thinkLabel,
              thinkElapsed
            )
          );
        }
      } else if (msg.content) {
        decorateCodeBlocks(body);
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
      const chips = contextChips(msg.ctx);
      if (chips.length) {
        bubble.append(
          el(
            'div',
            { class: 'ai-ctxchips', title: 'Context attached to this question' },
            ...chips.map((c) => el('span', { class: 'ai-ctxchip', text: c }))
          )
        );
      }
    }
    // Meta row: send time on every message, plus a star on your own questions
    // to file them away in the prompt library.
    const time = formatTime(msg.ts);
    if (time || msg.role === 'user') {
      const meta = el('div', { class: 'ai-msg-meta' });
      if (time) meta.append(el('time', { class: 'ai-msg-time', text: time }));
      if (msg.role === 'user' && msg.content) {
        meta.append(
          el('button', {
            class: 'ai-star',
            type: 'button',
            title: 'Save this question to the prompt library',
            'aria-label': 'Save this question to the prompt library',
            text: '⭐',
            onClick: () => savePrompt(msg.content),
          })
        );
      }
      bubble.append(meta);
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

    // 🔊 — read this reply aloud (markdown stripped for natural speech).
    const speakBtn = el('button', {
      class: 'ai-speak',
      type: 'button',
      text: '🔊',
      title: 'Read aloud',
      'aria-label': 'Read this reply aloud',
      onClick: () => toggleSpeak(msg, speakBtn),
    });

    // 👍 / 👍 — persisted with the reply; 👎 opens a "what was wrong?" note.
    const upBtn = el('button', {
      class: `ai-fb${msg.feedback === 1 ? ' is-on' : ''}`,
      type: 'button',
      text: '👍',
      title: 'Good reply',
      'aria-label': 'Good reply',
      onClick: () => setFeedback(msg, 1),
    });
    const downBtn = el('button', {
      class: `ai-fb${msg.feedback === -1 ? ' is-on' : ''}`,
      type: 'button',
      text: '👎',
      title: 'Bad reply — tell me why',
      'aria-label': 'Bad reply',
      onClick: () => setFeedback(msg, -1),
    });

    const foot = el('div', { class: `ai-msg-foot${msg.feedback === -1 ? ' is-open' : ''}` }, copyBtn, regenBtn, speakBtn, upBtn, downBtn, stats);

    if (msg.feedback === -1) {
      const noteInput = el('input', {
        class: 'ai-note-input',
        type: 'text',
        placeholder: 'What was wrong? (optional)',
        value: msg.feedbackNote || '',
        'aria-label': 'What was wrong with this reply',
      });
      foot.append(
        noteInput,
        el('button', {
          class: 'ai-msg-action',
          type: 'button',
          text: 'Save note',
          onClick: () => {
            const v = noteInput.value.trim();
            if (v) msg.feedbackNote = v;
            else delete msg.feedbackNote;
            saveChat(history);
            toast(v ? 'Note saved with this reply.' : 'Note cleared.');
            renderHistory();
          },
        })
      );
    }
    if (msg.feedbackNote && msg.feedback !== -1) {
      foot.append(el('span', { class: 'ai-note', text: `Note: ${msg.feedbackNote}` }));
    }

    return foot;
  }

  /** Toggles 👍/👎 on a reply (and re-renders so the state shows). */
  function setFeedback(msg, v) {
    msg.feedback = msg.feedback === v ? 0 : v; // clicking again clears it
    if (msg.feedback === 1) delete msg.feedbackNote; // 👍 makes an old complaint stale
    saveChat(history);
    renderHistory();
    if (msg.feedback === -1) {
      const note = messagesNode.querySelector('.ai-note-input');
      note?.focus(); // the "what was wrong?" box is ready for typing
    }
  }

  /** Adds a one-click Copy button to every code block in a rendered reply. */
  function decorateCodeBlocks(body) {
    for (const pre of body.querySelectorAll('pre')) {
      if (pre.querySelector('.ai-code-copy')) continue;
      const code = pre.querySelector('code');
      pre.append(
        el('button', {
          class: 'ai-code-copy',
          type: 'button',
          text: 'Copy',
          onClick: async () => {
            const ok = await copyText((code || pre).textContent);
            toast(ok ? 'Code copied.' : 'Could not copy — your browser blocked it.', ok ? 'ok' : 'error');
          },
        })
      );
    }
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
    // Compact history: everything but the last few messages hides behind a
    // divider so long chats stay scannable (expand/collapse is one click).
    const { older, recent } = splitOlder(history);
    if (older.length) {
      messagesNode.append(
        el('button', {
          class: 'ai-older',
          type: 'button',
          text: showOlder
            ? '▴ Hide earlier messages'
            : `▸ Show ${older.length} earlier message${older.length === 1 ? '' : 's'}`,
          onClick: () => {
            showOlder = !showOlder;
            renderHistory();
          },
        })
      );
    }
    for (const m of (showOlder ? history : recent)) messagesNode.append(messageNode(m));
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
    syncJump();
    refreshTokenMeter();
    // Keep an active find-in-chat highlight in sync with the fresh DOM
    // (never mid-stream — walking the tree on every token would be wasteful).
    if (findQuery && !streamingMsg) applyFind(findQuery, { jump: false });
  }

  /** Recomputes the context meter in the header after every render. */
  function refreshTokenMeter() {
    const { route, session } = currentContext(store);
    const system = buildSystemPrompt({ route, session });
    const tokens = contextTokens(history, system);
    tokenBadge.textContent = `~${tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : tokens} tok`;
    tokenBadge.dataset.level = tokenLevel(tokens);
    tokenBadge.title =
      `≈${tokens} tokens of context (working budget ~${Math.round(CONTEXT_BUDGET / 1000)}k) — click to inspect`;
    tokenBadge.hidden = false;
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

    const { route, session } = currentContext(store);
    const insights = session
      ? getFramework(session.category)?.insights?.(session.answers, { session, matrix: session.matrix }) || []
      : [];
    const matches =
      session?.category === 'debugging' && session.answers?.actual
        ? (await import('../knowledge/index.js')).diagnose(session.answers.actual)
        : [];

    // What this question carries — rendered as chips under it, saved with it.
    const ctx = {
      where: describeLocation(route),
      problem: session?.title,
      insights: insights.length,
      matches: matches.length,
      deep,
      style,
    };

    // A retry of the same text reuses the turn already in history.
    if (!(history[history.length - 1]?.role === 'user' && history[history.length - 1].content === text)) {
      addMessage('user', text, ctx);
    } else {
      renderHistory();
    }

    const system = buildSystemPrompt({ route, session, matches, insights }) +
      styleSuffix(style) +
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
        ts: Date.now(),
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
            ts: Date.now(),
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
          ts: Date.now(),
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
    stopSpeak(); // no orphaned narration over an empty chat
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
    if (!panelOpen) stopSpeak(); // never narrate into a closed panel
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
