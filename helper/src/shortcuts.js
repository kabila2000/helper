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
