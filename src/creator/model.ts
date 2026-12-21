import { compareRef, fromKey, initialPosition, isRef, verseKey, type Passage } from '../bible/reference';
import { translations, type Translation } from '../lib/profile';

export const formats = {
  square: [1080, 1080], portrait: [1080, 1350], phone: [1080, 1920],
  landscape: [1920, 1080], desktop: [2560, 1440], uhd: [3840, 2160],
} as const;
export type Format = keyof typeof formats | 'custom';
export const templates = {
  nature: { color: '#fffaf0', overlay: 40, gradient: 44 },
  classic: { background: 'vellum', color: '#302a20', overlay: 0, gradient: 0, shadow: false, latinFont: 'serif' },
  minimal: { background: 'linen', color: '#203629', overlay: 0, gradient: 0, shadow: false, latinFont: 'sans' },
  modern: { background: 'ink', color: '#faf5e9', align: 'left', overlay: 0, gradient: 25, latinFont: 'sans', shadow: false },
  bilingual: { mode: 'both', size: 71, chineseSize: 71, spacing: 139, gradient: 44 },
  dusk: { background: 'evening', overlay: 57, gradient: 29, color: '#fff2d9' },
  airy: { background: 'mist', overlay: 0, gradient: 0, color: '#2b4437', shadow: false },
} as const;
export type Template = keyof typeof templates;

export interface Design {
  passage: Passage; mode: 'english' | 'chinese' | 'both'; english: Translation; chinese: Translation; chineseFirst: boolean;
  template: Template; format: Format; width: number; height: number;
  background: string; fit: 'cover' | 'contain'; zoom: number; panX: number; panY: number;
  overlay: number; overlayColor: '#000000' | '#ffffff'; gradient: number; shadow: boolean; color: string;
  align: 'left' | 'center' | 'right'; x: number; y: number; size: number; chineseSize: number;
  latinFont: 'serif' | 'sans'; chineseFont: 'serif' | 'sans'; spacing: number;
  reference: 'small' | 'classic' | 'bold'; jpeg: number;
}
export const defaults: Design = {
  passage: { first: initialPosition, last: { ...initialPosition, verse: 2 } },
  mode: 'english', english: 'web', chinese: 'cuvs', chineseFirst: false,
  template: 'nature', format: 'portrait', width: 1080, height: 1350,
  background: 'still-water', fit: 'cover', zoom: 100, panX: 50, panY: 50,
  overlay: 40, overlayColor: '#000000', gradient: 44, shadow: true, color: '#fffaf0',
  align: 'center', x: 50, y: 50, size: 83, chineseSize: 81,
  latinFont: 'serif', chineseFont: 'sans', spacing: 139, reference: 'classic', jpeg: 93,
};
export const templateKeys = [
  'background', 'overlay', 'overlayColor', 'gradient', 'shadow', 'color', 'align', 'x', 'y', 'size', 'chineseSize',
  'latinFont', 'chineseFont', 'spacing', 'reference', 'fit', 'zoom', 'panX', 'panY',
] as const;
export function applyTemplate(design: Design, id: Template): Design {
  return { ...design, ...Object.fromEntries(templateKeys.map((key) => [key, defaults[key]])), ...templates[id], template: id };
}
export const limit = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function dimensions(design: Design): readonly [number, number] {
  return design.format === 'custom' ? [design.width, design.height] : formats[design.format];
}
export function validDimensions(width: number, height: number) {
  return Number.isInteger(width) && Number.isInteger(height) && Math.min(width, height) >= 480 &&
    Math.max(width, height) <= 4096 && width * height <= 12_000_000;
}
export const validPassage = (p: Passage | undefined): p is Passage =>
  !!p && isRef(p.first) && isRef(p.last) && compareRef(p.first, p.last) <= 0;
export function creatorLink(passage?: Passage, translation?: Translation) {
  if (!passage) return '#/creator';
  const params = new URLSearchParams({ start: verseKey(passage.first), end: verseKey(passage.last) });
  if (translation) params.set('edition', translation);
  return '#/creator?' + params.toString();
}
export function routePassage(hash: string) {
  const params = new URLSearchParams(hash.split('?')[1]);
  const first = fromKey(params.get('start') ?? '');
  const last = fromKey(params.get('end') ?? '');
  const passage = { first, last };
  const raw = params.get('edition');
  return validPassage(passage) ? { passage, edition: translations.find((id) => id === raw) } : undefined;
}
export function initialDesign(raw: unknown): Design {
  const candidate = raw as Partial<Design> | null;
  if (!candidate || !validPassage(candidate.passage)) return { ...defaults };
  const design = { ...defaults, ...candidate };
  if (!validDimensions(...dimensions(design))) return { ...defaults, passage: design.passage };
  return design;
}
