import { el, mount, formatDate, toast, confirmAction, download, deleteWithUndo } from './dom.js';
import { getFramework } from '../frameworks/index.js';
import { sessionToMarkdown, slugify } from '../markdown.js';
import { serializeSessions, parseBackup, mergeSessions, backupFilename } from '../backup.js';

const CATEGORY_TONE = { everyday: 'badge-green', decision: 'badge-blue', debugging: 'badge-amber' };

function sessionCard(session, ctx, onChange) {
  const framework = getFramework(session.category);

  const remove = () => deleteWithUndo(ctx.store, session, onChange);

  const exportOne = () => {
    download(`${slugify(session.title)}.md`, sessionToMarkdown(session, framework));
    toast('Exported as Markdown.');
  };

  return el(
    'article',
    { class: 'card session-card' },
    el(
      'div',
      { class: 'session-card-head' },
      el('span', { class: `badge ${CATEGORY_TONE[session.category] || 'badge-gray'}`, text: framework?.label || session.category }),
      el('span', { class: `status status-${session.status}`, text: session.status === 'solved' ? '✓ solved' : '● open' })
    ),
    el('h3', {}, el('a', { href: `#/session/${session.id}`, text: session.title })),
    session.description
      ? el('p', { class: 'muted clamp', text: session.description })
      : null,
    el(
      'div',
      { class: 'session-card-foot' },
      el('span', { class: 'micro', text: `Updated ${formatDate(session.updatedAt)}` }),
      el(
        'div',
        { class: 'row-actions' },
        el('a', { class: 'btn btn-secondary btn-sm', href: `#/session/${session.id}`, text: 'Open' }),
        el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: 'Export', onClick: exportOne }),
        el('button', { class: 'btn btn-ghost btn-sm danger', type: 'button', text: 'Delete', onClick: remove })
      )
    )
  );
}

export function renderLibrary(app, ctx, params = {}) {
  let status = params.status || 'all';
  let category = params.category || 'all';
  let query = params.q || '';

  const listNode = el('div', { class: 'session-grid' });

  const statusChips = ['all', 'open', 'solved'].map((s) =>
    el('button', {
      class: `chip${status === s ? ' chip-active' : ''}`,
      type: 'button',
      text: s === 'all' ? 'All' : s === 'open' ? 'Open' : 'Solved',
      onClick: () => {
        status = s;
        syncChips();
        renderList();
      },
    })
  );

  const CATEGORY_CHIPS = [
    ['all', 'All types'],
    ['everyday', 'Everyday life'],
    ['decision', 'Decision'],
    ['debugging', 'Debugging'],
  ];

  const categoryChips = CATEGORY_CHIPS.map(([value, label]) =>
    el('button', {
      class: `chip${category === value ? ' chip-active' : ''}`,
      type: 'button',
      text: label,
      onClick: () => {
        category = value;
        syncChips();
        renderList();
      },
    })
  );

  function syncChips() {
    ['all', 'open', 'solved'].forEach((s, i) => {
      statusChips[i].classList.toggle('chip-active', status === s);
    });
    CATEGORY_CHIPS.forEach(([value], i) => {
      categoryChips[i].classList.toggle('chip-active', category === value);
    });
  }

  const searchInput = el('input', {
    class: 'input search-input',
    type: 'search',
    placeholder: 'Search your problems…',
    value: query,
    onInput: (e) => {
      query = e.target.value;
      renderList();
    },
  });

  // --- Backup / restore ----------------------------------------------------

  function backupAll() {
    const sessions = ctx.store.list();
    if (!sessions.length) {
      toast('Nothing to back up yet — start a problem first.', 'error');
      return;
    }
    download(
      backupFilename(),
      serializeSessions(sessions),
      'application/json;charset=utf-8'
    );
    toast(`Backed up ${sessions.length} problem${sessions.length === 1 ? '' : 's'}.`);
  }

  async function restoreBackup(file) {
    let raw;
    try {
      raw = await file.text();
    } catch {
      toast('Could not read that file.', 'error');
      return;
    }

    const parsed = parseBackup(raw);
    if (!parsed.ok) {
      toast(parsed.error, 'error');
      return;
    }

    const existing = ctx.store.list();
    const preview = mergeSessions(existing, parsed.sessions);
    if (!preview.added && !preview.updated) {
      toast('Nothing new in that backup — you already have all of it.');
      return;
    }

    const summary = [
      preview.added ? `${preview.added} new` : '',
      preview.updated ? `${preview.updated} updated` : '',
    ]
      .filter(Boolean)
      .join(', ');
    const keep = existing.length
      ? ` Your ${existing.length} existing problem${existing.length === 1 ? '' : 's'} are kept.`
      : '';
    if (!confirmAction(`Restore ${summary} from this backup?${keep}`)) return;

    ctx.store.replaceAll(preview.sessions);
    toast(`Restored ${preview.added + preview.updated} problem${preview.added + preview.updated === 1 ? '' : 's'}.`);
    renderList();
  }

  const fileInput = el('input', {
    type: 'file',
    accept: '.json,application/json',
    style: { display: 'none' },
    onChange: (e) => {
      const file = e.target.files?.[0];
      e.target.value = ''; // allow picking the same file again
      if (file) restoreBackup(file);
    },
  });

  const backupBtn = el('button', {
    class: 'btn btn-secondary btn-sm',
    type: 'button',
    text: 'Backup',
    title: 'Download all problems as a JSON backup file',
    onClick: backupAll,
  });

  const restoreBtn = el('button', {
    class: 'btn btn-secondary btn-sm',
    type: 'button',
    text: 'Restore',
    title: 'Import a Helper backup file',
    onClick: () => fileInput.click(),
  });

  function renderList() {
    const sessions = ctx.store.list({
      status: status === 'all' ? undefined : status,
      category: category === 'all' ? undefined : category,
      query,
    });
    const stats = ctx.store.stats();

    const empty =
      stats.total === 0
        ? el(
            'div',
            { class: 'panel empty-state' },
            el('h2', { text: 'Your library is empty' }),
            el('p', { class: 'muted', text: 'Every problem you work through gets saved here automatically — with its insights and action plan.' }),
            el('a', { class: 'btn btn-primary', href: '#/new', text: 'Start a problem' })
          )
        : el(
            'div',
            { class: 'panel empty-state compact' },
            el('p', { class: 'muted', text: 'No problems match that filter.' })
          );

    mount(listNode, sessions.length ? sessions.map((s) => sessionCard(s, ctx, renderList)) : empty);
  }

  renderList();

  mount(
    app,
    el(
      'section',
      { class: 'narrow wide' },
      el(
        'div',
        { class: 'section-head' },
        el('div', {},
          el('h1', { text: 'Library' }),
          el('p', { class: 'muted', text: 'Everything you have worked through, newest first.' })
        ),
        el('a', { class: 'btn btn-primary', href: '#/new', text: '+ New problem' })
      ),
      el('div', { class: 'toolbar' }, statusChips, searchInput,
        el('div', { class: 'toolbar-actions' }, backupBtn, restoreBtn),
        fileInput),
      el('div', { class: 'toolbar toolbar-types' },
        el('span', { class: 'micro toolbar-types-label', text: 'Type' }),
        categoryChips),
      listNode
    )
  );
}
