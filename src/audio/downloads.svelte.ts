import { invoke } from '@tauri-apps/api/core';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { desktop } from '../platform';
import type { Recording } from './catalog';

interface Saved { id: string; blob: Blob; hash: string; url: string; track: Recording }
interface AudioDB extends DBSchema { files: { key: string; value: Saved } }
interface Job { id: string; loaded: number; total: number; completed: number; count: number }
export const canDownload = (track: Recording) => !!track.download &&
  (desktop || new URL(track.url, location.href).origin === location.origin ||
    new URL(track.url).hostname === 'account-media.s3.amazonaws.com');
const maxFile = 48 * 1024 * 1024;
const maxLibrary = 2 * 1024 * 1024 * 1024;
let connection: Promise<IDBPDatabase<AudioDB>> | undefined;
function open() {
  if (connection) return connection;
  const pending = openDB<AudioDB>('stillbrook-audio-media', 1, {
    upgrade(db) { db.createObjectStore('files', { keyPath: 'id' }); },
    blocking() { void pending.then((db) => db.close()); connection = undefined; },
    terminated() { connection = undefined; },
  });
  connection = pending;
  void pending.catch(() => { if (connection === pending) connection = undefined; });
  return pending;
}

async function hash(blob: Blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function validAudio(blob: Blob) {
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  return blob.size >= 512 && blob.size <= maxFile && (header.startsWith('ID3') || header.startsWith('OggS') ||
    header.startsWith('RIFF') && header.slice(8) === 'WAVE' || bytes[0] === 255 && (bytes[1] & 224) === 224);
}

export async function fetchRecording(track: Recording, signal: AbortSignal, report: (bytes: number, total: number) => void = () => {}) {
  // Native downloads use tightly scoped Range requests. Web deployments can provide a
  // same-origin mirror, or fetch media directly when the publisher supplies CORS.
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  let total = 0;
  let type = 'audio/mpeg';
  if (desktop) {
    const length = await invoke<number>('audio_length', { url: track.url });
    if (!Number.isInteger(length) || length < 512 || length > maxFile) throw Error('integrity');
    total = length;
    while (loaded < total) {
      signal.throwIfAborted();
      const size = Math.min(total - loaded, 512 * 1024);
      const bytes = new Uint8Array(await invoke<ArrayBuffer>('audio_part', { url: track.url, start: loaded, size, total }));
      if (bytes.length !== size) throw Error('integrity');
      chunks.push(bytes);
      loaded += size;
      report(loaded, total);
    }
  } else {
    const response = await fetch(track.url, { signal, credentials: 'omit' });
    if (!response.ok || !response.body) throw Error('network');
    total = Number(response.headers.get('content-length')) || 0;
    type = response.headers.get('content-type')?.split(';')[0] ?? '';
    if (new URL(track.url).hostname === 'account-media.s3.amazonaws.com' && /^(?:audio\/mp3|(?:application|binary)\/octet-stream)$/.test(type)) type = 'audio/mpeg';
    if (total > maxFile || !type.startsWith('audio/')) throw Error('integrity');
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        loaded += value.byteLength;
        if (loaded > maxFile) throw Error('integrity');
        chunks.push(new Uint8Array(value));
        report(loaded, total);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  signal.throwIfAborted();
  const blob = new Blob(chunks, { type });
  const valid = await validAudio(blob);
  if (!valid || total && blob.size !== total) throw Error('integrity');
  return blob;
}

class AudioDownloads {
  saved = $state.raw<Record<string, { size: number; track: Recording }>>({});
  current = $state.raw<Job>();
  error = $state<'network' | 'storage' | 'integrity'>();
  private controller?: AbortController;
  private retryTracks: Recording[] = [];
  get bytes() { return Object.values(this.saved).reduce((sum, item) => sum + item.size, 0); }

  async initialize() {
    try {
      const db = await open();
      const tx = db.transaction('files');
      const catalog: typeof this.saved = {};
      for await (const cursor of tx.store) {
        const { id, track, blob } = cursor.value;
        catalog[id] = { size: blob.size, track };
      }
      await tx.done;
      this.saved = catalog;
    } catch { this.error = 'storage'; }
  }

  async offline(track: Recording) {
    if (!track.download) return;
    const db = await open();
    const saved = await db.get('files', track.id);
    if (!saved) return;
    if (saved.url === track.url && await validAudio(saved.blob) && await hash(saved.blob) === saved.hash) return saved.blob;
    await this.remove(track.id);
    this.error = 'integrity';
  }

  async remove(id: string) {
    try {
      await (await open()).delete('files', id);
      const next = { ...this.saved };
      delete next[id];
      this.saved = next;
    } catch { this.error = 'storage'; }
  }

  async storage() {
    await this.initialize();
    return Object.values(this.saved).reduce((sum, item) => {
      if (item.track.kind === 'bible') sum.narration += item.size;
      else sum.recordedHymns += item.size;
      return sum;
    }, { narration: 0, recordedHymns: 0 });
  }

  async clear() {
    this.cancel();
    await (await open()).clear('files');
    this.saved = {};
    this.retryTracks = [];
  }

  cancel() { this.controller?.abort(); }
  retry() { return this.save(this.retryTracks); }

  async save(tracks: Recording[]) {
    if (this.controller) return;
    this.retryTracks = tracks.filter((track) => track.download && !this.saved[track.id]);
    if (!this.retryTracks.length) return;
    const controller = this.controller = new AbortController();
    const { signal } = controller;
    this.error = undefined;
    let completed = 0;
    for (const track of this.retryTracks) {
      this.current = { id: track.id, loaded: 0, total: 0, completed, count: this.retryTracks.length };
      let storing = false;
      try {
        const blob = await fetchRecording(track, signal, (loaded, total) => {
          this.current = { id: track.id, loaded, total, completed, count: this.retryTracks.length };
        });
        storing = true;
        if (this.bytes + blob.size > maxLibrary) throw Error('storage');
        const digest = await hash(blob);
        const db = await open();
        signal.throwIfAborted();
        await db.put('files', { id: track.id, blob, hash: digest, url: track.url, track });
        this.saved = { ...this.saved, [track.id]: { size: blob.size, track } };
        completed++;
      } catch (error) {
        if (!signal.aborted) this.error = storing ? 'storage' : error instanceof Error && error.message === 'integrity' ? 'integrity' : 'network';
        break;
      }
    }
    this.current = undefined;
    this.controller = undefined;
  }
}
export const downloads = new AudioDownloads();
