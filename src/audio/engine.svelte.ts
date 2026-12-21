import { adjacentRecording, allowsSpeechCleanup, type Recording } from './catalog';
import { restartWritesBlocked } from '../data/restart-work';
import { observePlayback, playbackEvent } from './playback-diagnostics';
import { canDownload, downloads, fetchRecording } from './downloads.svelte';
import { addPlayback, coveredSeconds, listeningQualifies, listenKey, type Evidence } from './listening';
import { createBibleRepository } from '../platform/bible';
import { activityRecorded } from '../platform/progress';
import { transferGenerationKey, withAuxiliaryWrite } from '../data/transfer-channel';
import { observe } from '../progress/model';
import { attachmentUrl } from '../resources/media';

const storage = 'stillbrook:audio:v1';
const maximumQueue = 250;
const defaultVolume = .85;
const validVolume = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value)
  ? Math.max(0, Math.min(1, value)) : fallback;
const speedChoices = [.75, 1, 1.15, 1.25, 1.5, 1.75, 2] as const;
type Speed = typeof speedChoices[number];
type Repeat = 'off' | 'all' | 'one';
export const speeds = speedChoices;
export type PlaybackError = 'source' | 'offline' | 'autoplay' | 'progress';

function restored() {
  try { return JSON.parse(localStorage.getItem(storage) ?? '{}') as Partial<Snapshot>; }
  catch { return {}; }
}
interface Snapshot {
  track: Recording; queue: Recording[]; shuffle: boolean; repeat: Repeat;
  autoNext: boolean; cleanNarration: boolean; speed: Speed; volume: number; muted: boolean;
  lastAudibleVolume?: number; positions: Record<string, number>; evidence: Record<string, Evidence>;
}
function mix<T>(items: T[]) {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const pick = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[pick]] = [shuffled[pick], shuffled[i]];
  }
  return shuffled;
}

class AudioEngine {
  private transferGeneration: string | null = null;
  private savingSnapshot = false;
  private snapshotChanged = false;
  private detach?: () => void;
  private element?: HTMLAudioElement;
  private generation = 0;
  private blob?: string;
  private pendingSeek = 0;
  private baseline?: { position: number; time: number; rate: number };
  private evidence: Record<string, Evidence> = {};
  private recording = new Set<string>();
  private saveAt = 0;
  private sleepTimeout?: number;
  private rendering?: AbortController;
  private resumeGeneration = 0;
  track = $state.raw<Recording>();
  queue = $state.raw<Recording[]>([]);
  positions = $state.raw<Record<string, number>>({});
  shuffle = $state(false);
  repeat = $state<Repeat>('off');
  autoNext = $state(true);
  cleanNarration = $state(false);
  cleaned = $state<boolean>();
  speed = $state<Speed>(1);
  volume = $state(defaultVolume);
  private lastAudibleVolume = defaultVolume;
  muted = $state(false);
  position = $state(0);
  duration = $state(0);
  playing = $state(false);
  loading = $state(false);
  expanded = $state(false);
  local = $state(false);
  sleepUntil = $state(0);
  sleepMinutes = $state(0);
  error = $state<PlaybackError>();
  get music() { return this.track && !['bible', 'sample'].includes(this.track.kind); }
  get previous() { return this.neighbor(-1); }
  get next() { return this.neighbor(1); }

  restore() {
    try { this.transferGeneration = localStorage.getItem(transferGenerationKey); } catch { /* Optional storage. */ }
    const saved = restored();
    this.evidence = saved.evidence ?? {};
    this.track = saved.track;
    this.queue = saved.queue ?? [];
    this.positions = saved.positions ?? {};
    this.shuffle = saved.shuffle ?? false;
    this.repeat = saved.repeat ?? 'off';
    this.autoNext = saved.autoNext ?? true;
    this.cleanNarration = saved.cleanNarration ?? false;
    this.speed = saved.speed && speedChoices.includes(saved.speed) ? saved.speed : 1;
    this.volume = validVolume(saved.volume, defaultVolume);
    this.lastAudibleVolume = this.volume || validVolume(saved.lastAudibleVolume, defaultVolume) || defaultVolume;
    this.muted = saved.muted ?? false;
    this.position = this.track ? this.positions[this.track.id] ?? 0 : 0;
  }

  private media() {
    if (this.element) return this.element;
    const element = document.createElement('audio');
    element.preload = 'metadata';
    element.hidden = true;
    document.body.append(element);
    this.detach = this.attach(element);
    return element;
  }

  prepareResume() {
    if (this.track) this.media();
  }

  dispose() {
    const element = this.element;
    this.detach?.();
    this.detach = undefined;
    element?.remove();
  }

  private attach(element: HTMLAudioElement) {
    this.element = element;
    element.volume = this.volume;
    element.muted = this.muted;
    const listeners = new AbortController();
    const on = <K extends keyof HTMLMediaElementEventMap>(event: K, handler: () => void) =>
      element.addEventListener(event, handler, { signal: listeners.signal });
    on('canplay', () => playbackEvent('ready', element));
    on('playing', () => { playbackEvent('playing', element); this.loading = false; this.playing = true; this.baseline = undefined; this.systemState(); });
    on('waiting', () => { playbackEvent('buffering', element); if (!element.paused && !element.ended) this.loading = true; this.baseline = undefined; });
    on('pause', () => { if (!element.paused || !element.getAttribute('src')) return; this.sample(); this.loading = false; this.playing = false; this.baseline = undefined; this.persist(); this.systemState(); });
    on('seeking', () => { this.baseline = undefined; });
    on('seeked', () => this.sample());
    on('volumechange', () => { if (element.muted || !element.volume) this.baseline = undefined; });
    on('timeupdate', () => { playbackEvent('progress', element); this.sample(); });
    on('loadedmetadata', () => {
      this.duration = Number.isFinite(element.duration) ? element.duration : 0;
      if (this.pendingSeek && this.duration) element.currentTime = Math.min(this.pendingSeek, Math.max(0, this.duration - .1));
      this.pendingSeek = 0;
      element.playbackRate = this.speed;
    });
    on('ended', () => { this.sample(true); this.onEnded(); });
    on('error', () => {
      if (!this.track || !element.getAttribute('src')) return;
      playbackEvent('error', element);
      this.playing = this.loading = false;
      this.error = !this.local && !navigator.onLine ? 'offline' : 'source';
      this.systemState();
    });
    const system = navigator.mediaSession;
    if (system) {
      const actions: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {
        play: () => { if (element.paused && !this.loading) void this.resume(); }, pause: () => element.pause(),
        previoustrack: () => { void this.step(-1); }, nexttrack: () => { void this.step(1); },
        seekbackward: ({ seekOffset }) => this.seek(this.position - (seekOffset ?? 15)),
        seekforward: ({ seekOffset }) => this.seek(this.position + (seekOffset ?? 15)),
        seekto: ({ seekTime }) => { if (seekTime !== undefined) this.seek(seekTime); },
        stop: () => this.close(),
      };
      for (const [action, handler] of Object.entries(actions)) {
        try { system.setActionHandler(action as MediaSessionAction, handler); } catch { /* Browser support varies. */ }
      }
    }
    const save = () => this.persist();
    const visible = () => { if (this.sleepUntil && Date.now() >= this.sleepUntil) this.sleep(0, true); };
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', visible);
    return () => {
      listeners.abort();
      this.resetMedia();
      this.sleep(0);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', visible);
      if (system) for (const action of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack', 'stop'] as const) {
        try { system.setActionHandler(action, null); } catch { /* Browser support varies. */ }
      }
      this.element = undefined;
    };
  }

  systemTitle(title: string, artist: string) {
    if (navigator.mediaSession && typeof MediaMetadata !== 'undefined') {
      navigator.mediaSession.metadata = this.track ? new MediaMetadata({ title, artist }) : null;
    }
    this.systemState();
  }

  private systemState() {
    if (!navigator.mediaSession) return;
    navigator.mediaSession.playbackState = this.track ? this.playing ? 'playing' : 'paused' : 'none';
    if (this.duration > 0 && navigator.mediaSession.setPositionState) {
      try { navigator.mediaSession.setPositionState({ duration: this.duration, playbackRate: this.speed,
        position: Math.min(this.position, this.duration) }); } catch { /* Duration can change while loading. */ }
    }
  }

  // Callers hold the personal-transfer lock through restart preparation.
  checkpointForRestart() {
    if (localStorage.getItem(transferGenerationKey) !== this.transferGeneration) throw Error('backup-auxiliary-conflict');
    this.element?.pause();
    this.sample();
    const snapshot = this.serializedSnapshot();
    localStorage.setItem(storage, snapshot);
    return snapshot;
  }

  private serializedSnapshot() {
    const limit = <T>(entries: Record<string, T>, count: number) => Object.fromEntries(Object.entries(entries).slice(-count));
    return JSON.stringify({
      track: this.track?.kind === 'sample' ? undefined : this.track,
      queue: this.queue, positions: limit(this.positions, 300), evidence: limit(this.evidence, 48),
      volume: this.volume, lastAudibleVolume: this.lastAudibleVolume, muted: this.muted, speed: this.speed, repeat: this.repeat, shuffle: this.shuffle, autoNext: this.autoNext, cleanNarration: this.cleanNarration,
    });
  }

  private persist() {
    if (this.savingSnapshot) { this.snapshotChanged = true; return; }
    this.savingSnapshot = true;
    void withAuxiliaryWrite(async () => {
      this.snapshotChanged = false;
      if (localStorage.getItem(transferGenerationKey) !== this.transferGeneration) return;
      localStorage.setItem(storage, this.serializedSnapshot());
    }).catch(() => { /* Playback remains available while transfer or storage prevents a checkpoint. */ }).finally(() => {
      this.savingSnapshot = false;
      if (this.snapshotChanged) { this.snapshotChanged = false; this.persist(); }
    });
  }

  private resetMedia() {
    playbackEvent('replaced');
    if (this.element) {
      this.element.pause();
      this.element.removeAttribute('src');
      this.element.load();
    }
    if (this.blob) URL.revokeObjectURL(this.blob);
    this.blob = undefined;
    this.rendering?.abort();
    this.rendering = undefined;
    this.baseline = undefined;
  }

  async load(track: Recording, queue?: Recording[], restart = false, startPlaying = true) {
    if (restartWritesBlocked()) return;
    const element = this.media();
    const generation = ++this.generation;
    this.resumeGeneration++;
    this.resetMedia();
    if (startPlaying) observePlayback(element);
    this.track = track;
    if (queue) {
      const rest = [...new Map(queue.filter((item) => item.id !== track.id).map((item) => [item.id, item])).values()];
      this.queue = [track, ...(this.shuffle ? mix(rest) : rest)].slice(0, maximumQueue);
    } else if (!this.queue.some((item) => item.id === track.id)) {
      this.queue = track.kind === 'bible' || track.kind === 'sample' ? [] : [track];
    }
    this.duration = 0;
    this.position = this.pendingSeek = restart ? 0 : this.positions[track.id] ?? 0;
    this.loading = true;
    this.cleaned = undefined;
    this.playing = false;
    this.error = undefined;
    this.local = !track.download;
    this.persist();
    let url = track.url;
    let blob: Blob | undefined;
    try {
      if (track.download) {
        blob = await downloads.offline(track).catch(() => undefined);
        if (!blob && !navigator.onLine) throw Error('offline');
      }
      if (generation !== this.generation) return;
      if (this.cleanNarration && allowsSpeechCleanup(track) && (blob || canDownload(track))) {
        const controller = this.rendering = new AbortController();
        try {
          const original = blob ?? await fetchRecording(track, controller.signal);
          const { quieterNarration } = await import('./narration');
          const cleaned = await quieterNarration(original, controller.signal);
          blob = cleaned ?? original;
          if (generation === this.generation) this.cleaned = !!cleaned;
        } catch {
          if (generation === this.generation) this.cleaned = false;
        } finally {
          if (this.rendering === controller) this.rendering = undefined;
        }
      }
      if (track.kind === 'personal' && track.hymnId) {
        const asset = await attachmentUrl(track.hymnId, 'audio', track.url);
        URL.revokeObjectURL(asset.url);
        blob = new Blob([asset.bytes], { type: track.url });
      }
      if (track.midi) {
        if (generation !== this.generation) return;
        const controller = this.rendering = new AbortController();
        const data = blob ? await blob.arrayBuffer() : await fetch(url, { signal: controller.signal }).then((response) => {
          if (!response.ok) throw Error('source');
          return response.arrayBuffer();
        });
        controller.signal.throwIfAborted();
        const worker = new Worker(new URL('./midi.worker.ts', import.meta.url), { type: 'module' });
        try {
          blob = await new Promise<Blob>((resolve, reject) => {
            worker.onmessage = ({ data }) => data instanceof Blob ? resolve(data) : reject(Error('midi'));
            worker.onerror = () => reject(Error('midi'));
            controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
            worker.postMessage(data, [data]);
          });
        } finally {
          worker.terminate();
          if (this.rendering === controller) this.rendering = undefined;
        }
      }
      if (generation !== this.generation || this.element !== element) return;
      if (restartWritesBlocked()) { this.loading = false; return; }
      if (blob) { url = this.blob = URL.createObjectURL(blob); this.local = true; }
      element.src = url;
      if (startPlaying) playbackEvent('source', element);
      element.volume = this.volume;
      element.muted = this.muted;
      element.defaultPlaybackRate = this.speed;
      element.playbackRate = this.speed;
      if (startPlaying) {
        await element.play();
        if (generation === this.generation) playbackEvent('accepted', element);
      } else this.loading = false;
    } catch (error) {
      if (generation !== this.generation) return;
      this.loading = this.playing = false;
      if (startPlaying) playbackEvent('rejected', element);
      if (error instanceof DOMException && error.name === 'AbortError') return;
      this.error = error instanceof DOMException && error.name === 'NotAllowedError' ? 'autoplay' :
        (!this.local && !navigator.onLine ? 'offline' : 'source');
    }
  }

  async resume() {
    if (restartWritesBlocked()) return;
    if (!this.track) return;
    const element = this.media();
    if (this.loading && !element.getAttribute('src')) {
      this.generation++;
      this.resetMedia();
      this.loading = false;
      return;
    }
    if (!element.getAttribute('src') || element.error) return this.load(this.track);
    if (!element.paused) {
      this.resumeGeneration++;
      element.pause();
      return;
    }
    const attempt = ++this.resumeGeneration;
    this.error = undefined;
    observePlayback(element, true);
    try {
      await element.play();
      if (attempt === this.resumeGeneration) playbackEvent('accepted', element);
    }
    catch (error) {
      if (attempt === this.resumeGeneration) playbackEvent('rejected', element);
      if (attempt !== this.resumeGeneration || (error instanceof DOMException && error.name === 'AbortError')) return;
      this.error = error instanceof DOMException && error.name === 'NotAllowedError' ? 'autoplay' : 'source';
    }
  }

  close() {
    if (restartWritesBlocked()) return;
    this.generation++;
    this.resumeGeneration++;
    this.resetMedia();
    this.track = undefined;
    this.expanded = this.playing = this.loading = false;
    this.duration = this.position = 0;
    this.error = undefined;
    this.sleep(0);
    this.persist();
  }

  private neighbor(direction: -1 | 1) {
    if (!this.track) return;
    const index = this.queue.findIndex(({ id }) => id === this.track?.id);
    if (index >= 0 && this.queue[index + direction]) return this.queue[index + direction];
    if (this.track.kind === 'bible') return adjacentRecording(this.track, direction);
    if (index >= 0 && this.repeat === 'all') return direction === 1 ? this.queue[0] : this.queue.at(-1);
  }

  step(direction: -1 | 1) {
    const next = this.neighbor(direction);
    if (next) return this.load(next);
  }

  queueNext(track: Recording) {
    if (!this.track) return this.load(track, [track]);
    if (this.track.id === track.id) return;
    const list = this.queue.filter(({ id }) => id !== track.id);
    let index = list.findIndex(({ id }) => id === this.track?.id);
    if (index === -1) { list.unshift(this.track); index = 0; }
    list.splice(index + 1, 0, track);
    this.queue = list.slice(0, maximumQueue);
    this.persist();
  }

  editQueue(id: string, direction?: -1 | 1) {
    const index = this.queue.findIndex((track) => track.id === id);
    if (index < 0 || id === this.track?.id) return;
    const list = [...this.queue];
    if (direction === undefined) list.splice(index, 1);
    else {
      const other = index + direction;
      if (other < 0 || other >= list.length || list[other].id === this.track?.id) return;
      [list[index], list[other]] = [list[other], list[index]];
    }
    this.queue = list;
    this.persist();
  }

  setRepeat(repeat: Repeat) { this.repeat = repeat; this.persist(); }
  setAutoNext(value: boolean) { this.autoNext = value; this.persist(); }
  setCleanNarration(value: boolean) {
    this.cleanNarration = value;
    this.persist();
    if (this.track && this.element && allowsSpeechCleanup(this.track) &&
      (this.element.getAttribute('src') || this.loading)) {
      void this.load(this.track, undefined, false, !this.element.paused || this.loading);
    }
  }
  setShuffle(value: boolean) {
    this.shuffle = value;
    const index = this.queue.findIndex(({ id }) => id === this.track?.id);
    if (value && index >= 0) this.queue = [...this.queue.slice(0, index + 1), ...mix(this.queue.slice(index + 1))];
    this.persist();
  }
  setVolume(value: number, commit = true) {
    this.volume = validVolume(value, this.volume);
    if (this.volume > 0) {
      this.lastAudibleVolume = this.volume;
      this.muted = false;
    }
    if (this.element) {
      this.element.volume = this.volume;
      this.element.muted = this.muted;
    }
    if (this.muted || !this.volume) this.baseline = undefined;
    if (commit) this.persist();
  }

  saveVolume() { this.persist(); }

  setMuted(value: boolean) {
    if (!value && !this.volume) { this.setVolume(this.lastAudibleVolume); return; }
    this.muted = value;
    if (this.element) this.element.muted = value;
    if (value) this.baseline = undefined;
    this.persist();
  }
  setSpeed(value: Speed) {
    if (!speedChoices.includes(value)) return;
    if (this.element) this.element.playbackRate = value;
    this.baseline = undefined;
    this.speed = value;
    this.persist();
  }

  seek(value: number) {
    if (restartWritesBlocked()) return;
    if (!this.element || !Number.isFinite(value) || !this.duration) return;
    this.baseline = undefined;
    this.element.currentTime = Math.min(this.duration, Math.max(0, value));
    this.position = this.element.currentTime;
    this.rememberPosition();
    this.persist();
  }

  sleep(minutes: number, expired = false) {
    if (this.sleepTimeout !== undefined) window.clearTimeout(this.sleepTimeout);
    if (expired) this.element?.pause();
    this.sleepMinutes = minutes;
    this.sleepUntil = minutes ? Date.now() + minutes * 60_000 : 0;
    if (minutes) this.sleepTimeout = window.setTimeout(() => this.sleep(0, true), minutes * 60_000);
  }

  private onEnded() {
    const track = this.track;
    if (!track) return;
    const { [track.id]: ignored, ...positions } = this.positions;
    this.positions = positions;
    this.persist();
    const next = this.next;
    if (this.music && this.repeat === 'one') void this.load(track, undefined, true);
    else if (next && (track.kind !== 'bible' || this.autoNext)) void this.load(next);
  }

  private rememberPosition() {
    const track = this.track;
    if (!track || track.kind === 'sample' || this.pendingSeek) return;
    const { [track.id]: ignored, ...recent } = this.positions;
    this.positions = { ...recent, [track.id]: this.position };
  }

  private sample(ending = false) {
    const element = this.element;
    const track = this.track;
    if (!element || !track || !element.getAttribute('src') || !element.readyState) return;
    const position = element.currentTime;
    this.position = position;
    this.rememberPosition();
    const time = performance.now();
    const previous = this.baseline;
    const audible = !element.muted && element.volume > 0;
    this.baseline = audible && !element.paused && !element.seeking && !this.loading
      ? { position, time, rate: element.playbackRate } : undefined;
    if (audible && previous && track.ref && !element.seeking && (ending || this.baseline)) {
      const date = new Date();
      const stamp = observe(date);
      const key = listenKey(track.ref, stamp.day);
      const evidenceKey = track.id + ':' + stamp.day;
      const current = addPlayback(this.evidence[evidenceKey] ?? { spans: [], seconds: 0 },
        previous.position, position, (time - previous.time) / 1000, previous.rate);
      const { [evidenceKey]: ignored, ...recent } = this.evidence;
      this.evidence = { ...recent, [evidenceKey]: current };
      const covered = coveredSeconds(current);
      if (listeningQualifies(covered, current.seconds, this.duration) && !this.recording.has(key)) {
        this.recording.add(key);
        const entry = { ref: track.ref, at: date.toISOString(), localDay: stamp.day, offsetMinutes: stamp.offset,
          covered, seconds: current.seconds, duration: this.duration, method: 'audio-listening' };
        void createBibleRepository().then((repo) => repo.write({ [key]: entry })).then(activityRecorded).catch(() => {
          this.recording.delete(key);
          this.error = 'progress';
        });
      }
    }
    if (time - this.saveAt > 4000) {
      this.saveAt = time;
      this.persist();
    }
    this.systemState();
  }
}
export const audioPlayer = new AudioEngine();
