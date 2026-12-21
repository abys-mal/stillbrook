import type { Settings } from '../lib/profile';
import type { ProgressView } from '../platform/progress';

export function reminderDue(view: ProgressView | null, settings: Settings, date: Date) {
  const hour = date.getHours();
  return !!view && !view.rollback && settings.notifications.enabled && settings.notifications.streak &&
    hour >= 19 && hour < 22 && !view.summary.today.active && view.summary.streak.current > 0;
}

export function deviceRemindersAvailable() {
  return 'Notification' in window && 'serviceWorker' in navigator;
}

export async function sendDeviceReminder(message: string, day: string, reserve: () => Promise<boolean>) {
  if (!deviceRemindersAvailable() || Notification.permission !== 'granted') return;
  const registration = await navigator.serviceWorker.getRegistration();
  if (registration?.active && await reserve()) {
    await registration.showNotification('Stillbrook', { body: message, tag: 'streak-' + day, silent: true });
  }
}
