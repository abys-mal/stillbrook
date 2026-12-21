const key = 'stillbrook:pwa-update-prompts';
export function pwaPrompts() {
  try { return localStorage.getItem(key) !== 'off'; } catch { return true; }
}
export function setPwaPrompts(enabled: boolean) {
  try { localStorage.setItem(key, enabled ? 'on' : 'off'); }
  catch { return; }
  window.dispatchEvent(new Event(key));
}
export function watchPwaPrompts(callback: () => void) {
  const sync = (event: StorageEvent) => { if (event.key === key) callback(); };
  window.addEventListener(key, callback);
  window.addEventListener('storage', sync);
  return () => {
    window.removeEventListener(key, callback);
    window.removeEventListener('storage', sync);
  };
}
