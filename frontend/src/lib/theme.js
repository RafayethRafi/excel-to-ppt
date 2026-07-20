// Light/dark theme toggle persisted to localStorage. `initTheme` runs before
// React mounts (see main.jsx) so the first paint matches the saved preference.

const KEY = 'xl2pptx-theme';

export function initTheme() {
  const saved = localStorage.getItem(KEY);
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = saved ? saved === 'dark' : prefersDark;
  document.documentElement.classList.toggle('dark', dark);
}

export function toggleTheme() {
  const dark = !document.documentElement.classList.contains('dark');
  document.documentElement.classList.toggle('dark', dark);
  localStorage.setItem(KEY, dark ? 'dark' : 'light');
  return dark;
}

export function isDark() {
  return document.documentElement.classList.contains('dark');
}
