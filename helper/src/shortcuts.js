/**
 * Chat-chrome helpers: message timestamps and the keyboard-shortcut map.
 * Pure logic only — the assistant UI wires these into real key events.
 */

/** Formats an epoch-ms timestamp as local HH:MM. Returns '' for nothing. */
export function formatTime(ts) {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * The shortcut list shown in the ? overlay. Pure data so the overlay and the
 * tests always agree on what is documented.
 */
export const SHORTCUTS = [
  { keys: '⌘K / Ctrl+K', what: 'Open or close the assistant' },
  { keys: 'Enter', what: 'Send the message' },
  { keys: 'Shift + Enter', what: 'New line in the message' },
  { keys: '/', what: 'Slash-command palette (/plan, /fix, …)' },
  { keys: '↑', what: 'Edit your last question' },
  { keys: 'Alt + R', what: 'Regenerate the last reply' },
  { keys: 'Alt + C', what: 'Copy the last reply' },
  { keys: '?', what: 'Show this shortcut list' },
  { keys: 'Esc', what: 'Exit full screen first, then close' },
  { keys: '↓ Latest', what: 'Jump back to the newest message' },
];

/**
 * Maps a keydown event to a shortcut action id.
 *
 * - 'toggle' (⌘K/Ctrl+K) works everywhere, even while typing.
 * - 'regen' / 'copy' are suppressed while typing in ordinary fields, but the
 *   assistant's own composer counts as safe (composer: true) because the
 *   handler always prevents the default (no ®/© gets inserted).
 * - 'help' is suppressed while typing anywhere — the ? button in the header
 *   is the discoverable way in.
 *
 * @param {KeyboardEvent} e the keydown event
 * @param {{typing?: boolean, composer?: boolean}} [opts]
 * @returns {'toggle'|'regen'|'copy'|'help'|null}
 */
export function matchShortcut(e, { typing = false, composer = false } = {}) {
  const key = String(e.key || '');
  if ((e.metaKey || e.ctrlKey) && !e.altKey && key.toLowerCase() === 'k') return 'toggle';
  if (e.altKey && !e.metaKey && !e.ctrlKey && (!typing || composer)) {
    const k = key.toLowerCase();
    if (k === 'r') return 'regen';
    if (k === 'c') return 'copy';
  }
  if (key === '?' && !typing) return 'help';
  return null;
}

// --- Find in chat ---------------------------------------------------------

/** Case-insensitive match count (non-overlapping). Empty needle → 0. */
export function countMatches(haystack, needle) {
  const h = String(haystack || '');
  const n = String(needle || '');
  if (!n) return 0;
  let count = 0;
  let i = h.toLowerCase().indexOf(n.toLowerCase());
  while (i !== -1) {
    count += 1;
    i = h.toLowerCase().indexOf(n.toLowerCase(), i + n.length);
  }
  return count;
}

/** Wrap-around navigation for n matches: nextIndex(2, 5, +1) → 3. */
export function nextIndex(current, total, delta) {
  if (total <= 0) return -1;
  return (((current + delta) % total) + total) % total;
}

/**
 * Strips markdown noise so a reply reads naturally aloud: fenced code blocks
 * keep their code but lose the fences, emphasis markers and heading hashes go.
 * @param {string} text
 * @returns {string}
 */
export function stripForSpeech(text) {
  return String(text ?? '')
    .replace(/```[a-z]*\n?/gi, ' ') // fence markers
    .replace(/`([^`]+)`/g, '$1') // inline code keeps the code
    .replace(/^#{1,6}\s+/gm, '') // heading hashes
    .replace(/\*\*([^*]+)\*\*/g, '$1') // bold
    .replace(/\*([^*]+)\*/g, '$1') // italic
    .replace(/^\s*[-*+]\s+/gm, '') // list bullets (keep the items)
    .replace(/^\s*\d+\.\s+/gm, '') // numbered markers (keep the items)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // links → label
    .replace(/\s+/g, ' ')
    .trim();
}

// --- Voice auto-send ------------------------------------------------------

/**
 * Decides whether a finished dictation should send itself. Only when the
 * session actually heard speech, there is text to send, and no reply is
 * already streaming.
 *
 * @param {{heard?: boolean, text?: string, busy?: boolean}} state
 * @returns {boolean}
 */
export function shouldAutoSend(state) {
  const { heard, text, busy } = state || {};
  return Boolean(heard && String(text || '').trim() && !busy);
}

// --- Usage stats ----------------------------------------------------------

/**
 * Summarises a chat for the 📊 overlay: volume, speed, tokens and feedback.
 * Averages only count replies that actually recorded stats.
 *
 * @param {Array} history
 * @returns {{questions: number, replies: number, avgSeconds: number|null,
 *   totalTokens: number, up: number, down: number, noted: number}}
 */
export function summarizeChat(history = []) {
  let questions = 0;
  let replies = 0;
  let up = 0;
  let down = 0;
  let noted = 0;
  let secondsSum = 0;
  let secondsN = 0;
  let totalTokens = 0;

  for (const m of history) {
    if (m?.role === 'user') {
      questions += 1;
    } else if (m?.role === 'assistant') {
      replies += 1;
      const secs = Number(m.stats?.seconds);
      if (Number.isFinite(secs) && secs > 0) {
        secondsSum += secs;
        secondsN += 1;
      }
      const tok = Number(m.stats?.tokens);
      totalTokens += Number.isFinite(tok) && tok > 0 ? tok : Math.ceil(String(m.content || '').length / 4);
      if (m.feedback === 1) up += 1;
      if (m.feedback === -1) {
        down += 1;
        if (m.feedbackNote) noted += 1;
      }
    }
  }

  return {
    questions,
    replies,
    avgSeconds: secondsN ? Math.round((secondsSum / secondsN) * 10) / 10 : null,
    totalTokens,
    up,
    down,
    noted,
  };
}
