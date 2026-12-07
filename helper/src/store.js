const STORAGE_KEY = 'helper.sessions.v1';

/** In-memory storage shim used in tests and non-browser environments. */
export function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

/** Returns localStorage when usable, otherwise an in-memory fallback. */
export function defaultStorage() {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return memoryStorage();
    const probe = '__helper_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return memoryStorage();
  }
}

function makeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

const normalizeText = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * Creates the session store. A session is the unit of work:
 * { id, title, category, description, status, answers, matrix, createdAt, updatedAt }
 */
export function createStore(storage = defaultStorage()) {
  function readAll() {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      // Corrupt data should never brick the app.
      return [];
    }
  }

  function writeAll(sessions) {
    storage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  }

  function validate(session) {
    if (!session || typeof session !== 'object') throw new Error('Session must be an object');
    if (!session.id) throw new Error('Session requires an id');
    if (!normalizeText(session.title)) throw new Error('Session requires a title');
    if (!normalizeText(session.category)) throw new Error('Session requires a category');
    return session;
  }

  return {
    list({ status, category, query } = {}) {
      const q = normalizeText(query).toLowerCase();
      return readAll()
        .filter((s) => (status ? s.status === status : true))
        .filter((s) => (category ? s.category === category : true))
        .filter((s) =>
          q
            ? `${s.title} ${s.description || ''}`.toLowerCase().includes(q)
            : true
        )
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    },

    get(id) {
      return readAll().find((s) => s.id === id) || null;
    },

    create({ title, category, description = '' }) {
      const now = Date.now();
      const session = validate({
        id: makeId(),
        title: normalizeText(title),
        category: normalizeText(category),
        description: normalizeText(description),
        status: 'open',
        answers: {},
        matrix: null,
        createdAt: now,
        updatedAt: now,
      });
      const all = readAll();
      all.push(session);
      writeAll(all);
      return session;
    },

    /** Full replace (upsert). Used after any in-place edit. */
    save(session) {
      const updated = validate({ ...session, updatedAt: Date.now() });
      const all = readAll();
      const idx = all.findIndex((s) => s.id === updated.id);
      if (idx === -1) all.push(updated);
      else all[idx] = updated;
      writeAll(all);
      return updated;
    },

    update(id, patch) {
      const all = readAll();
      const idx = all.findIndex((s) => s.id === id);
      if (idx === -1) return null;
      const merged = { ...all[idx], ...patch, id, updatedAt: Date.now() };
      validate(merged);
      all[idx] = merged;
      writeAll(all);
      return merged;
    },

    remove(id) {
      const all = readAll();
      const next = all.filter((s) => s.id !== id);
      const removed = next.length !== all.length;
      if (removed) writeAll(next);
      return removed;
    },

    clear() {
      storage.removeItem(STORAGE_KEY);
    },

    /** Bulk replace — used by backup restore. Returns the count written. */
    replaceAll(sessions) {
      const list = Array.isArray(sessions) ? sessions : [];
      writeAll(list);
      return list.length;
    },

    stats() {
      const all = readAll();
      const byCategory = {};
      for (const s of all) byCategory[s.category] = (byCategory[s.category] || 0) + 1;
      return {
        total: all.length,
        open: all.filter((s) => s.status === 'open').length,
        solved: all.filter((s) => s.status === 'solved').length,
        byCategory,
      };
    },
  };
}
