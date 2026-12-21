import { publicAsset } from "../lib/public-asset";
import { openDB, type DBSchema } from 'idb';
import { checksum, identifier } from './format';
import { validPassage, type PlanDefinition, type Localized } from '../resources/model';

export interface PackCollection { id: string; title: Localized; passages: PlanDefinition['days'][number] }
type Category = 'collections' | 'plans';
export interface PackageInfo {
  id: string; version: number; category: Category; language: 'en-zh'; title: Localized; description: Localized;
  license: string; attribution: string; source: string; compatible: number; url: string; bytes: number; sha256: string;
}
interface Content { collections: PackCollection[]; plans: PlanDefinition[] }
interface Installed { info: PackageInfo; content: Content; installed: number }
interface PackageDB extends DBSchema { installed: { key: string; value: Installed } }
const open = () => openDB<PackageDB>('stillbrook-packages', 1, { upgrade(db) { db.createObjectStore('installed', { keyPath: 'info.id' }); } });
export const packMax = 4 * 1024 * 1024;
const fail = (code: string): never => { throw Error(code); };
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const words = (x: unknown): x is Localized => Array.isArray(x) && x.length === 3 && x.every((part) => typeof part === 'string' && part.length > 0 && part.length <= 600);

export function validListing(x: unknown): x is PackageInfo {
  return object(x) && identifier(x.id) && typeof x.version === 'number' && Number.isSafeInteger(x.version) && x.version > 0 &&
    (x.category === 'plans' || x.category === 'collections') && x.language === 'en-zh' && words(x.title) && words(x.description) &&
    typeof x.license === 'string' && x.license.length <= 160 && typeof x.attribution === 'string' && x.attribution.length <= 250 &&
    typeof x.source === 'string' && /^\/[a-z0-9./-]+$/i.test(x.source) && !x.source.includes('..') &&
    typeof x.compatible === 'number' && Number.isInteger(x.compatible) &&
    typeof x.url === 'string' && /^\/packages\/[a-z0-9-]+\.sbpack$/.test(x.url) &&
    typeof x.bytes === 'number' && Number.isInteger(x.bytes) && x.bytes > 0 && x.bytes <= packMax &&
    typeof x.sha256 === 'string' && /^[0-9a-f]{64}$/.test(x.sha256);
}

export async function verifyPackage(info: PackageInfo, content: Uint8Array<ArrayBuffer>): Promise<Content> {
  if (info.compatible !== 1) fail('package-incompatible');
  if (info.bytes !== content.byteLength || await checksum(content) !== info.sha256) fail('package-integrity');
  const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(content));
  if (!object(value) || value.id !== info.id || value.version !== info.version || value.schema !== 1 ||
      Object.keys(value).some((key) => !['id', 'version', 'schema', 'entries'].includes(key)) ||
      !Array.isArray(value.entries) || !value.entries.length || value.entries.length > 50) return fail('package-format');

  const ids = new Set();
  const lists = (x: unknown) => Array.isArray(x) && x.length > 0 && x.length <= 100 && x.every(validPassage);
  const output: Content = { plans: [], collections: [] };
  for (const entry of value.entries) {
    if (!object(entry) || !identifier(entry.id) || !entry.id.startsWith(info.id + '-') || ids.has(entry.id) || !words(entry.title)) fail('package-format');
    const row = entry as { id: string; title: Localized; passages: PackCollection['passages']; days: PlanDefinition['days']; description: Localized };
    ids.add(row.id);
    if (info.category === 'plans') {
      if (!Array.isArray(row.days) || !row.days.length || row.days.length > 366 || !row.days.every(lists) || !words(row.description)) fail('package-format');
      output.plans.push({ id: row.id, title: row.title, days: row.days, description: row.description, reward: false });
    } else {
      if (!lists(row.passages)) fail('package-format');
      output.collections.push({ id: row.id, title: row.title, passages: row.passages });
    }
  }
  return output;
}
export async function catalog() {
  const response = await fetch(publicAsset('packages/catalog.json'));
  if (!response.ok) fail('package-network');
  const data: unknown = await response.json();
  if (!object(data) || data.version !== 1 || !Array.isArray(data.packages) || !data.packages.every(validListing)) return fail('package-format');
  return data.packages as PackageInfo[];
}

class PackageLibrary {
  installed = $state.raw<Installed[]>([]);
  current = $state.raw<{ id: string; loaded: number; total: number }>();
  private controller?: AbortController;
  get plans() { return this.installed.flatMap((item) => item.content.plans); }
  get collections() { return this.installed.flatMap((item) => item.content.collections); }
  get bytes() { return this.installed.reduce((total, item) => total + item.info.bytes, 0); }
  async initialize() { this.installed = await (await open()).getAll('installed'); }
  cancel() { this.controller?.abort(); }

  async download(info: PackageInfo) {
    if (this.controller) return;
    if (!validListing(info) || info.compatible !== 1) fail('package-incompatible');
    const control = this.controller = new AbortController();
    const signal = control.signal;
    this.current = { id: info.id, loaded: 0, total: info.bytes };
    try {
      const response = await fetch(publicAsset(info.url), { cache: 'no-store', credentials: 'omit', redirect: 'error', signal });
      if (!response.ok || !response.body) fail('package-network');
      const reader = response.body!.getReader();
      const bytes = new Uint8Array(info.bytes);
      let length = 0;
      try {
        for (;;) {
          signal.throwIfAborted();
          const next = await reader.read();
          if (next.done) break;
          if (length + next.value.length > info.bytes) fail('package-integrity');
          bytes.set(next.value, length);
          length += next.value.length;
          this.current = { id: info.id, loaded: length, total: info.bytes };
        }
      } finally { await reader.cancel().catch(() => {}); }
      if (length !== info.bytes) fail('package-integrity');
      await this.install(info, bytes, signal);
    } finally { this.current = undefined; this.controller = undefined; }
  }
  async install(info: PackageInfo, bytes: Uint8Array<ArrayBuffer>, signal?: AbortSignal) {
    if (!validListing(info)) fail('package-format');
    const content = await verifyPackage(info, bytes);
    signal?.throwIfAborted();
    const db = await open();
    const tx = db.transaction('installed', 'readwrite', { durability: 'strict' });
    const prior = await tx.store.get(info.id);
    if (prior && prior.info.version > info.version || signal?.aborted) {
      await tx.done;
      if (signal?.aborted) signal.throwIfAborted();
      fail('package-older');
    }
    await tx.store.put({ info, content, installed: Date.now() });
    await tx.done;
    await this.initialize();
  }
  async remove(id: string) {
    if (this.current) return;
    await (await open()).delete('installed', id);
    await this.initialize();
  }
}
export const packages = new PackageLibrary();
