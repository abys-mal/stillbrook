import { storedMedia } from '../platform/resources';
import type { MediaKind } from './model';
export const limit = 16 * 1024 * 1024;
export async function readAttachment(file: File, kind: MediaKind) {
  if (!file.size || file.size > limit) throw Error('media-size');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const first = String.fromCharCode(...bytes.slice(0, 12));
  let type: string | undefined;
  if (kind === 'score') {
    if (first.startsWith('%PDF-')) type = 'application/pdf';
    else if (first.startsWith('GIF87a') || first.startsWith('GIF89a')) type = 'image/gif';
    else if (first.startsWith('\x89PNG\r\n\x1a\n')) type = 'image/png';
    else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) type = 'image/jpeg';
  } else {
    if (first.startsWith('RIFF') && first.slice(8) === 'WAVE') type = 'audio/wav';
    else if (first.startsWith('ID3') || (bytes[0] === 255 && (bytes[1] & 224) === 224)) type = 'audio/mpeg';
    else if (first.startsWith('OggS')) type = 'audio/ogg';
    else if (first.startsWith('fLaC')) type = 'audio/flac';
    else if (first.slice(4, 8) === 'ftyp') type = 'audio/mp4';
    else if (first.startsWith('MThd')) type = 'audio/midi';
  }
  if (!type) throw Error('media-type');
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 32768) chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 32768)));
  return { file: { name: file.name.slice(0, 180), type }, data: btoa(chunks.join('')) };
}
export async function attachmentUrl(id: string, kind: MediaKind, type: string) {
  const encoded = await storedMedia(id + ':' + kind);
  if (!encoded) throw Error('missing-resource-attachment');
  const binary = atob(encoded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return { url: URL.createObjectURL(new Blob([bytes], { type })), bytes };
}
