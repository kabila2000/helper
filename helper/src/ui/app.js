import { createStore } from '../store.js';
import { mount, el } from './dom.js';
import { renderHome } from './home.js';
import { renderNew } from './new.js';
import { renderSession } from './session.js';
import { renderLibrary } from './library.js';
import { renderKnowledge } from './knowledge.js';
import { mountAssistant } from './assistant.js';

function renderNotFound(app, ctx) {
  mount(
    app,
    el(
      'section',
      { class: 'panel empty-state' },
      el('h1', { text: 'Page not found' }),
      el('p', { class: 'muted', text: 'That route does not exist.' }),
      el('a', { class: 'btn btn-primary', href: '#/', text: 'Back home' })
    )
  );
}

function renderCrash(app, err) {
  mount(
    app,
    el(
      'section',
      { class: 'panel empty-state' },
      el('h1', { text: 'Something went wrong' }),
      el('p', { class: 'muted', text: String(err?.message || err) }),
      el('a', { class: 'btn btn-primary', href: '#/', text: 'Back home' })
    )
  );
}

/** Boots the SPA: hash routing over a shared store context. */
export function startApp() {
  const store = createStore();
  const app = document.getElementById('app');

  const ctx = {
    store,
    navigate(path) {
      const clean = path.startsWith('#') ? path.slice(1) : path;
      if (window.location.hash.replace(/^#/, '') === clean) render();
      else window.location.hash = clean;
    },
    refresh() {
      render();
    },
  };

  function parseRoute() {
    const raw = window.location.hash.replace(/^#/, '') || '/';
    const [pathPart, queryPart] = raw.split('?');
    return {
      parts: pathPart.split('/').filter(Boolean),
      params: Object.fromEntries(new URLSearchParams(queryPart || '')),
    };
  }

  function setActiveNav(section) {
    document.querySelectorAll('[data-nav]').forEach((a) => {
      const active = a.dataset.nav === section;
      a.classList.toggle('active', active);
      if (active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  function render() {
    const { parts, params } = parseRoute();
    const section = parts[0] || 'home';
    setActiveNav(section === 'session' || section === 'new' ? 'home' : section);

    try {
      if (!parts.length) renderHome(app, ctx);
      else if (section === 'new') renderNew(app, ctx, params);
      else if (section === 'session') renderSession(app, ctx, parts[1]);
      else if (section === 'library') renderLibrary(app, ctx, params);
      else if (section === 'knowledge') renderKnowledge(app, ctx, params);
      else renderNotFound(app, ctx);
    } catch (err) {
      console.error(err);
      renderCrash(app, err);
    }

    if (section !== 'session') window.scrollTo({ top: 0 });
  }

  window.addEventListener('hashchange', render);
  render();

  // Floating AI helper — mounted once, reads the route lazily.
  mountAssistant(ctx);
}
