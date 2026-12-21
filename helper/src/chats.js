/**
 * Pure logic for multiple AI chats: titles, migration from the single-chat
 * era, delete/restore, and the compact-history split. No DOM, no storage —
 * the UI gathers state, this decides what it becomes.
 */

/** Keeps only well-formed messages, newest-last, capped at `max`. */
export function cleanMessages(list, max = 12) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content)
    .slice(-max);
}

/**
 * The chat's title: its first question (whitespace collapsed, cut at `max`
 * characters). Chats with no question yet are "New chat".
 */
export function titleOf(messages = [], max = 42) {
  const first = (Array.isArray(messages) ? messages : []).find((m) => m?.role === 'user' && m.content);
  const t = String(first?.content || '').trim().replace(/\s+/g, ' ');
  if (!t) return 'New chat';
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

let seq = 0;
/** A fresh chat object; ids are unique enough for local storage. */
export function createChat(messages = [], now = Date.now()) {
  seq += 1;
  return {
    id: `c${now.toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    title: titleOf(messages),
    created: now,
    updated: now,
    messages: cleanMessages(messages),
  };
}

/**
 * Builds the stored chat state from whatever is in storage: a v1 chats blob
 * wins, else the legacy single chat (`helper.ai.chat.v1`) becomes chat #1,
 * else one empty chat. Always returns {v, activeId, chats} with a valid
 * activeId and at least one chat.
 *
 * @param {object|null} raw parsed chats blob (or null/invalid)
 * @param {Array} [legacy] messages from the single-chat era
 */
export function migrateChats(raw, legacy = []) {
  const seed = () => {
    const c = createChat(legacy);
    return { v: 1, activeId: c.id, chats: [c] };
  };
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.chats) || !raw.chats.length) return seed();

  const chats = raw.chats
    .filter((c) => c && typeof c.id === 'string' && Array.isArray(c.messages))
    .map((c) => ({
      id: c.id,
      title: typeof c.title === 'string' && c.title ? c.title : titleOf(c.messages),
      created: Number.isFinite(c.created) ? c.created : Date.now(),
      updated: Number.isFinite(c.updated) ? c.updated : Date.now(),
      messages: cleanMessages(c.messages),
    }));
  if (!chats.length) return seed();

  const activeId = chats.some((c) => c.id === raw.activeId) ? raw.activeId : chats[0].id;
  return { v: 1, activeId, chats };
}

/** The active chat object (falls back to a fresh empty chat). */
export function activeChat(state) {
  return state.chats.find((c) => c.id === state.activeId) || state.chats[0];
}

/** Deletes a chat by id; the last chat is never removed. Deleting the active
 *  chat activates its right-hand neighbour. Returns the same object if
 *  nothing changed (so callers can detect a no-op). */
export function removeChat(state, id) {
  const idx = state.chats.findIndex((c) => c.id === id);
  if (idx === -1 || state.chats.length === 1) return state;
  const chats = state.chats.filter((c) => c.id !== id);
  const activeId = state.activeId === id ? chats[Math.min(idx, chats.length - 1)].id : state.activeId;
  return { ...state, chats, activeId };
}

/** Puts a chat back at `index` (used by Undo) and makes it active. */
export function insertChat(state, chat, index = 0) {
  const chats = [...state.chats];
  chats.splice(Math.max(0, Math.min(index, chats.length)), 0, chat);
  return { ...state, chats, activeId: chat.id };
}

/**
 * Splits history for compact rendering: the last `keepLast` messages always
 * show; everything older hides behind a "show earlier" divider.
 * @returns {{older: Array, recent: Array}}
 */
export function splitOlder(history = [], keepLast = 6) {
  if (history.length <= keepLast) return { older: [], recent: history };
  return { older: history.slice(0, history.length - keepLast), recent: history.slice(-keepLast) };
}
