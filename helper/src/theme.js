/**
 * Theme handling: dark by default, light on request.
 * The choice persists per device under `helper.theme`.
 */

const THEME_KEY = 'helper.theme';

/** @returns {'dark'|'light'} */
export function loadTheme() {
  try {
    const saved = globalThis.localStorage?.getItem(THEME_KEY);
    return saved === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

/** Applies the theme to <html> and keeps the browser chrome in sync. */
export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light') root.setAttribute('data-theme', 'light');
  else root.removeAttribute('data-theme');

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f6f8fa' : '#0d1117');
}

/** Toggles the theme, persists it, and returns the new value. */
export function toggleTheme() {
  const next = loadTheme() === 'light' ? 'dark' : 'light';
  try {
    globalThis.localStorage?.setItem(THEME_KEY, next);
  } catch {
    /* storage unavailable — the toggle still works for this page view */
  }
  applyTheme(next);
  return next;
}
