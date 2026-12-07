import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTheme, applyTheme, toggleTheme } from '../src/theme.js';

/** Minimal stubs so theme.js can run outside a browser. */
function stubBrowser({ saved = null, themeColorContent = '#0d1117' } = {}) {
  const attrs = new Map();
  const meta = {
    content: themeColorContent,
    setAttribute(name, value) {
      if (name === 'content') this.content = value;
    },
  };
  globalThis.localStorage = {
    getItem: (k) => (k === 'helper.theme' ? saved : null),
    setItem: (k, v) => {
      if (k === 'helper.theme') saved = v;
    },
  };
  globalThis.document = {
    documentElement: {
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: (k) => attrs.delete(k),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    },
    querySelector: (sel) => (sel === 'meta[name="theme-color"]' ? meta : null),
  };
  return { attrs, meta, getSaved: () => saved };
}

function cleanup() {
  delete globalThis.localStorage;
  delete globalThis.document;
}

test('loadTheme defaults to dark and honours a saved light choice', () => {
  const s = stubBrowser({ saved: null });
  assert.equal(loadTheme(), 'dark');
  s.getSaved(); // noop
  cleanup();

  stubBrowser({ saved: 'light' });
  assert.equal(loadTheme(), 'light');
  cleanup();

  stubBrowser({ saved: 'banana' });
  assert.equal(loadTheme(), 'dark');
  cleanup();
});

test('applyTheme sets data-theme and syncs the browser theme color', () => {
  const s = stubBrowser();

  applyTheme('light');
  assert.equal(s.attrs.get('data-theme'), 'light');
  assert.equal(s.meta.content, '#f6f8fa');

  applyTheme('dark');
  assert.equal(s.attrs.has('data-theme'), false);
  assert.equal(s.meta.content, '#0d1117');

  cleanup();
});

test('toggleTheme flips, persists, and applies the theme', () => {
  const s = stubBrowser({ saved: 'dark' });

  assert.equal(toggleTheme(), 'light');
  assert.equal(s.getSaved(), 'light');
  assert.equal(s.attrs.get('data-theme'), 'light');

  assert.equal(toggleTheme(), 'dark');
  assert.equal(s.getSaved(), 'dark');
  assert.equal(s.attrs.has('data-theme'), false);

  cleanup();
});
