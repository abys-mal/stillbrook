(() => {
  let theme = window.__stillbrookStartupTheme;
  if (theme === undefined) {
    try { theme = localStorage.getItem('stillbrook:startup-theme'); } catch { /* System fallback. */ }
  }
  const dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#202622' : '#f7f6ef');
})();

