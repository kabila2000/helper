/**
 * Export / import of sessions as a JSON backup file.
 * Pure functions — the UI supplies the file text, this validates and merges.
 */

const BACKUP_KIND = 'helper-backup';
const BACKUP_VERSION = 1;

const text = (v) => (typeof v === 'string' ? v.trim() : '');

function isUsableSession(s) {
  return (
    !!s &&
    typeof s === 'object' &&
    !Array.isArray(s) &&
    text(s.id) &&
    text(s.title) &&
    text(s.category)
  );
}

/** Serializes sessions into a downloadable JSON backup string. */
export function serializeSessions(sessions) {
  const list = Array.isArray(sessions) ? sessions : [];
  return JSON.stringify(
    {
      app: 'Helper',
      kind: BACKUP_KIND,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      count: list.length,
      sessions: list,
    },
    null,
    2
  );
}

/**
 * Parses a backup file's text.
 * @returns {{ok: true, sessions: object[], skipped: number}}
 *          | {ok: false, error: string}
 */
export function parseBackup(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: 'That file is empty.' };
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }

  // Accept our own backups, but also a bare session array — people hand-edit.
  let list = null;
  if (Array.isArray(data)) {
    list = data;
  } else if (data && typeof data === 'object') {
    if (data.kind && data.kind !== BACKUP_KIND) {
      return { ok: false, error: 'That file is not a Helper backup.' };
    }
    if (Array.isArray(data.sessions)) list = data.sessions;
  }

  if (!list) {
    return { ok: false, error: 'That file is not a Helper backup (no sessions found).' };
  }

  const sessions = list.filter(isUsableSession);
  const skipped = list.length - sessions.length;

  if (!sessions.length) {
    return { ok: false, error: 'No usable sessions in that file.' };
  }
  return { ok: true, sessions, skipped };
}

/**
 * Merges imported sessions into the existing ones.
 * @param {object[]} existing
 * @param {object[]} incoming
 * @param {{mode?: 'merge'|'replace'}} [opts]
 *   merge (default): keep everything; on id conflicts the newer updatedAt wins.
 *   replace: incoming replaces the whole library.
 * @returns {{sessions: object[], added: number, updated: number, kept: number}}
 */
export function mergeSessions(existing, incoming, { mode = 'merge' } = {}) {
  const before = new Map((existing || []).map((s) => [s.id, s]));
  const list = incoming || [];
  const byNewest = (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0);

  if (mode === 'replace') {
    const added = list.filter((s) => !before.has(s.id)).length;
    return {
      sessions: [...list].sort(byNewest),
      added,
      updated: list.length - added,
      kept: 0,
    };
  }

  const result = new Map((existing || []).map((s) => [s.id, s]));
  let added = 0;
  let updated = 0;

  for (const s of list) {
    const prev = result.get(s.id);
    if (!prev) {
      added += 1;
      result.set(s.id, s);
    } else if ((s.updatedAt || 0) > (prev.updatedAt || 0)) {
      updated += 1;
      result.set(s.id, s);
    }
    // Same or older copy of an existing id: keep ours untouched.
  }

  const sessions = [...result.values()].sort(byNewest);
  return { sessions, added, updated, kept: Math.max(0, sessions.length - added - updated) };
}

/** Filename for a backup download, e.g. helper-backup-2026-12-06.json */
export function backupFilename(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `helper-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}
