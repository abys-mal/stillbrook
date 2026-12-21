export const backupStatusEvent = 'stillbrook:backup-status';

export function watchBackups(listener: (failed: boolean) => void) {
  const read = (event: Event) => listener((event as CustomEvent<boolean>).detail);
  window.addEventListener(backupStatusEvent, read);
  return () => window.removeEventListener(backupStatusEvent, read);
}

