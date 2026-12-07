import { el, mount, formatDate } from './dom.js';
import { frameworks } from '../frameworks/index.js';

const CATEGORY_TONE = { everyday: 'badge-green', decision: 'badge-blue', debugging: 'badge-amber' };

function frameworkCard(f) {
  return el(
    'article',
    { class: 'card framework-card' },
    el('div', { class: 'framework-emoji', 'aria-hidden': 'true', text: f.emoji }),
    el('h3', { text: f.label }),
    el('p', { class: 'muted', text: f.tagline }),
    el('p', { class: 'micro', text: `${f.steps.length} guided steps` }),
    el('a', { class: 'btn btn-secondary btn-sm', href: `#/new?category=${f.id}`, text: 'Start →' })
  );
}

function recentItem(session) {
  return el(
    'li',
    {},
    el(
      'a',
      { class: 'recent-row', href: `#/session/${session.id}` },
      el('span', { class: `badge ${CATEGORY_TONE[session.category] || 'badge-gray'}`, text: session.category }),
      el('span', { class: 'recent-title', text: session.title }),
      el('span', {
        class: `status status-${session.status}`,
        text: session.status === 'solved' ? '✓ solved' : 'open',
      }),
      el('span', { class: 'micro', text: formatDate(session.updatedAt) })
    )
  );
}

export function renderHome(app, ctx) {
  const stats = ctx.store.stats();
  const recent = ctx.store.list().slice(0, 5);

  const hero = el(
    'section',
    { class: 'hero' },
    el('p', { class: 'eyebrow', text: 'Problem-solving workbench' }),
    el(
      'h1',
      {},
      'What’s stuck? ',
      el('span', { class: 'accent', text: 'Let’s take it apart.' })
    ),
    el('p', {
      class: 'lede',
      text: 'Describe one problem, work a guided framework, and walk away with a concrete action plan — for everyday life, hard decisions, and stubborn bugs.',
    }),
    el(
      'div',
      { class: 'hero-actions' },
      el('a', { class: 'btn btn-primary', href: '#/new', text: '+ Start a new problem' }),
      el('a', { class: 'btn btn-ghost', href: '#/knowledge', text: 'Browse knowledge base' })
    )
  );

  const frameworksSection = el(
    'section',
    {},
    el('h2', { class: 'section-title', text: 'Pick a framework' }),
    el('div', { class: 'card-grid' }, frameworks.map(frameworkCard))
  );

  const statsStrip = el(
    'div',
    { class: 'stats-strip' },
    el('div', { class: 'stat' }, el('strong', { text: String(stats.total) }), el('span', { text: 'problems logged' })),
    el('div', { class: 'stat' }, el('strong', { text: String(stats.open) }), el('span', { text: 'still open' })),
    el('div', { class: 'stat' }, el('strong', { text: String(stats.solved) }), el('span', { text: 'solved' }))
  );

  const recentSection = el(
    'section',
    {},
    el(
      'div',
      { class: 'section-head' },
      el('h2', { class: 'section-title', text: 'Recent problems' }),
      stats.total > 0
        ? el('a', { class: 'link', href: '#/library', text: 'View all →' })
        : null
    ),
    recent.length
      ? el('ul', { class: 'recent-list' }, recent.map(recentItem))
      : el(
          'div',
          { class: 'panel empty-state compact' },
          el('p', { class: 'muted', text: 'Nothing here yet. Describe the thing that has been nagging you — it takes about two minutes.' }),
          el('a', { class: 'btn btn-primary btn-sm', href: '#/new', text: 'Start your first problem' })
        )
  );

  mount(app, hero, statsStrip, frameworksSection, recentSection);
}
