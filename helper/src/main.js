import { startApp } from './ui/app.js';
import { loadTheme, applyTheme, toggleTheme } from './theme.js';

// Re-apply in case the inline head script could not run (e.g. storage blocked).
applyTheme(loadTheme());

document.querySelector('.theme-toggle')?.addEventListener('click', (e) => {
  const next = toggleTheme();
  e.currentTarget.textContent = next === 'light' ? '☀️' : '🌙';
});

// Reflect the current theme in the button label.
const themeBtn = document.querySelector('.theme-toggle');
if (themeBtn) themeBtn.textContent = loadTheme() === 'light' ? '☀️' : '🌙';

startApp();
