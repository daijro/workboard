let currentTheme = 'dark';
try { currentTheme = localStorage.getItem('docs-theme') || currentTheme; } catch {}
document.documentElement.dataset.theme = currentTheme;
