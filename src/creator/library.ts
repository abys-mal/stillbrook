import { publicAsset } from "../lib/public-asset";
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { invoke } from '@tauri-apps/api/core';
import { desktop } from '../platform';
import { withAuxiliaryWrite } from '../data/transfer-channel';
import type { Design } from './model';
import { encode } from './render';

export interface ArtAsset {
  id: string; title: string; zh: string; group: 'lakes' | 'mountains' | 'forests' | 'meadows' | 'rivers' | 'sunsets' | 'coast' | 'clouds' | 'textures' | 'devotional';
  image: string; thumb: string; credit: string; license: string; source?: string; width: number; height: number;
}
export interface SavedDesign { id: string; name: string; design: Design; at: number }
interface CreatorDB extends DBSchema {
  designs: { key: string; value: SavedDesign };
  backgrounds: { key: string; value: Blob };
}
let connection: Promise<IDBPDatabase<CreatorDB>> | undefined;
export function openCreatorLibrary() {
  if (connection) return connection;
  const pending = openDB<CreatorDB>('stillbrook-creator', 1, {
    upgrade(db) { db.createObjectStore('designs', { keyPath: 'id' }); db.createObjectStore('backgrounds'); },
    blocking() { void pending.then((db) => db.close()); connection = undefined; },
    terminated() { connection = undefined; },
  });
  connection = pending;
  void pending.catch(() => { if (connection === pending) connection = undefined; });
  return pending;
}
let catalog: Promise<ArtAsset[]> | undefined;
export function loadAssets() {
  return catalog ??= fetch(publicAsset('creator/catalog.json')).then(async (response) => {
    if (!response.ok) throw Error('catalog');
    return (await response.json() as { assets: ArtAsset[] }).assets.map((asset) => ({
      ...asset, image: publicAsset(asset.image), thumb: publicAsset(asset.thumb),
    }));
  }).catch((error) => { catalog = undefined; throw error; });
}
export const designs = async () => (await (await openCreatorLibrary()).getAll('designs')).sort((a, b) => b.at - a.at);
export const saveDesign = async (value: SavedDesign) => withAuxiliaryWrite(async () => (await openCreatorLibrary()).put('designs', value));

function imageSize(v: DataView): [number, number] | undefined {
  const magic = v.getUint32(0);
  if (magic === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a && v.getUint32(12) === 0x49484452)
    return [v.getUint32(16), v.getUint32(20)];
  if (magic === 0x52494646 && v.getUint32(8) === 0x57454250) {
    const kind = v.getUint32(12);
    if (kind === 0x56503858 && !(v.getUint8(20) & 2)) {
      const read24 = (i: number) => 1 + v.getUint8(i) + (v.getUint8(i + 1) << 8) + (v.getUint8(i + 2) << 16);
      return [read24(24), read24(27)];
    }
    if (kind === 0x5650384c && v.getUint8(20) === 47) {
      const bits = v.getUint32(21, true);
      return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)];
    }
    if (kind === 0x56503820 && v.getUint8(23) === 0x9d && v.getUint16(24) === 0x012a)
      return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
  }
  if (v.getUint16(0) === 0xffd8) {
    for (let position = 2; position + 10 < v.byteLength;) {
      if (v.getUint8(position++) !== 0xff) break;
      let marker = v.getUint8(position++);
      while (marker === 0xff && position < v.byteLength) marker = v.getUint8(position++);
      if (marker === 0xda || marker === 0xd9 || position + 7 > v.byteLength) break;
      const length = v.getUint16(position);
      if (length < 2) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3].includes(marker) && length >= 8)
        return [v.getUint16(position + 5), v.getUint16(position + 3)];
      position += length;
    }
  }
}
export async function importBackground(file: File) {
  if (file.size < 32 || file.size > 20 * 1024 * 1024) throw Error('image-size');
  const size = imageSize(new DataView(await file.slice(0, 1024 * 1024).arrayBuffer()));
  if (!size || Math.min(...size) < 64 || Math.max(...size) > 12_000 || size[0] * size[1] > 32_000_000) throw Error('image-type');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const canvas = document.createElement('canvas');
  try {
    const scale = Math.min(1, 3840 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('canvas');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await encode(canvas, 'image/jpeg', .94);
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    const id = 'local-' + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    await withAuxiliaryWrite(async () => (await openCreatorLibrary()).put('backgrounds', blob, id));
    return id;
  } finally { bitmap.close(); canvas.width = canvas.height = 1; }
}

export async function selectBackdrop(id: string, assets: ArtAsset[]) {
  const value = id.startsWith('local-') ? await (await openCreatorLibrary()).get('backgrounds', id) : undefined;
  const url = value ? URL.createObjectURL(value) : assets.find((item) => item.id === id)?.image;
  if (!url) throw Error('missing-image');
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally { if (value) URL.revokeObjectURL(url); }
}
export async function writeExport(value: Blob, filename: string) {
  if (desktop) return withAuxiliaryWrite(async () => invoke<boolean>('save_verse_image', new Uint8Array(await value.arrayBuffer()), {
    headers: { 'stillbrook-filename': filename },
  }));
  const url = URL.createObjectURL(value);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return true;
}
