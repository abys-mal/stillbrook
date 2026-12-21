type Transition = 'request' | 'source' | 'ready' | 'buffering' | 'playing' | 'accepted' | 'rejected' | 'progress' | 'error' | 'replaced' | 'timeout';
interface Event { stage: Transition; elapsedMs: number; readyState?: number; errorCode?: number }
const buffer: Event[] = [];
let attempt: { start: number; position?: number; progressed: boolean; timer?: number } | undefined;

function enabled() {
  if (import.meta.env.DEV) return true;
  try { return sessionStorage.getItem('stillbrook:diagnose-playback') === '1'; }
  catch { return false; }
}

export function playbackEvent(stage: Transition, media?: HTMLMediaElement) {
  if (!attempt) return;
  if (stage === 'progress') {
    if (!media || media.paused || attempt.progressed) return;
    attempt.position ??= media.currentTime;
    if (media.currentTime <= attempt.position + .03) return;
    attempt.progressed = true;
  }
  if (stage === 'playing') attempt.position = media?.currentTime;
  if (['progress', 'rejected', 'error', 'replaced'].includes(stage)) window.clearTimeout(attempt.timer);
  buffer.push({ stage, elapsedMs: Math.round(performance.now() - attempt.start),
    readyState: media?.readyState, errorCode: media?.error?.code });
  if (buffer.length > 48) buffer.shift();
  if (stage === 'replaced') attempt = undefined;
}

export function observePlayback(media: HTMLMediaElement, resumed = false) {
  if (!enabled()) return;
  playbackEvent('replaced');
  attempt = { start: performance.now(), progressed: false };
  attempt.timer = window.setTimeout(() => playbackEvent('timeout', media), 8_000);
  playbackEvent('request', resumed ? media : undefined);
  // Opt-in in production. Expose counts and transitions only, never tracks or URLs.
  Object.defineProperty(window, 'stillbrookPlaybackDiagnostics', { configurable: true, value: () => buffer.slice() });
}
