import { limit, type Design } from './model';

export interface VerseLayer { text: string; reference: string; language: string; chinese: boolean }
export interface ArtLine { text: string; font: string; x: number; y: number; direction: CanvasTextAlign }
export interface ArtLayout { lines: ArtLine[]; overflow: boolean; box: { x: number; y: number; w: number; h: number } }

const opens = /[（〔〈《「『【〖［｛“‘]/u;
const closes = /[、。！？，：；）〕〉》」』】〗］｝…％”’]/u;
const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });

export function wrap(text: string, width: number, measure: (text: string) => number, chinese: boolean) {
  const units = chinese ? Array.from(segmenter.segment(text), ({ segment }) => segment) : text.split(/(\s+)/);
  const groups: string[] = [];
  for (const unit of units) {
    if (chinese && groups.length && (closes.test(unit) || opens.test(groups.at(-1)!.at(-1)!))) groups[groups.length - 1] += unit;
    else groups.push(unit);
  }
  const lines: string[] = [];
  let line = '';
  for (const group of groups) {
    if (!line && !group.trim()) continue;
    if (line && measure(line + group) > width && group.trim()) {
      lines.push(line.trimEnd());
      line = '';
    }
    if (measure(group) > width && !chinese) {
      for (const { segment } of segmenter.segment(group)) {
        if (line && measure(line + segment) > width) { lines.push(line); line = ''; }
        line += segment;
      }
    } else line += group;
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

export const fonts = {
  english: { serif: 'Studio Serif, Georgia, serif', sans: 'Studio Sans, Segoe UI, sans-serif' },
  simplified: 'Studio SC, Microsoft YaHei, sans-serif',
  traditional: 'Studio TC, Microsoft JhengHei, sans-serif',
};

function face(layer: VerseLayer, d: Design) {
  if (!layer.chinese) return fonts.english[d.latinFont];
  const sans = layer.language === 'zh-Hant' ? fonts.traditional : fonts.simplified;
  return d.chineseFont === 'serif' ? 'Songti SC, PMingLiU, SimSun, ' + sans : sans;
}

export function layout(ctx: Pick<CanvasRenderingContext2D, 'font' | 'measureText'>, d: Design, width: number, height: number, layers: VerseLayer[]): ArtLayout {
  const short = Math.min(width, height);
  const margin = short * .09;
  const top = d.format === 'phone' ? height * .18 : margin;
  const bottom = d.format === 'phone' ? height * .15 : margin;
  const horizontalRoom = width - margin * 2;
  const w = horizontalRoom * .92;
  const x = margin + (horizontalRoom - w) * d.x / 100;
  const maxHeight = height - top - bottom;
  const align: CanvasTextAlign = d.align === 'left' ? 'left' : d.align === 'right' ? 'right' : 'center';
  const anchor = align === 'left' ? x : align === 'right' ? x + w : x + w / 2;
  const box = { x, y: top, w, h: maxHeight };
  const minimum = Math.max(...layers.map(({ chinese }) => 29 / (chinese ? d.chineseSize : d.size)));
  const build = (scale: number) => {
    let y = 0, fits = true;
    const marks: ArtLine[] = [];
    for (const layer of layers) {
      const size = (layer.chinese ? d.chineseSize : d.size) * short / 1080 * scale;
      const font = '400 ' + size + 'px ' + face(layer, d);
      ctx.font = font;
      const lines = wrap(layer.text, w, (value) => ctx.measureText(value).width, layer.chinese);
      const height = size * d.spacing / 100;
      for (const line of lines) {
        fits &&= ctx.measureText(line).width <= w + .01;
        marks.push({ text: line, font, x: anchor, y: y + height / 2, direction: align });
        y += height;
      }
      y += size * .19;
      const caption = Math.max(short * .019, size * (d.reference === 'small' ? .38 : .49));
      const style = d.reference === 'classic' ? 'italic 400' : d.reference === 'bold' ? 'normal 700' : 'normal 400';
      ctx.font = style + ' ' + caption + 'px ' + face(layer, d);
      for (const line of wrap(layer.reference, w, (value) => ctx.measureText(value).width, layer.chinese)) {
        marks.push({ text: line, font: ctx.font, x: anchor, y: y + caption * .65, direction: align });
        y += caption * 1.33;
      }
      y += short * .037;
    }
    const h = Math.max(0, y - short * .037);
    return { marks, h, fits: fits && h <= maxHeight };
  };
  if (!layers.length) return { lines: [], overflow: false, box };
  if (layers.some((layer) => layer.text.length > 4000)) return { lines: [], overflow: true, box };
  let best = build(minimum);
  if (!best.fits) return { lines: [], overflow: true, box };
  let low = minimum, high = 1;
  for (let i = 0; i < 11; i++) {
    const middle = (low + high) / 2;
    const attempt = build(middle);
    if (attempt.fits) { best = attempt; low = middle; } else high = middle;
  }
  const start = top + (maxHeight - best.h) * limit(d.y, 0, 100) / 100;
  return { lines: best.marks.map((line) => ({ ...line, y: line.y + start })), overflow: false, box: { x, y: start, w, h: best.h } };
}

export function imageBox(w: number, h: number, sourceW: number, sourceH: number, design: Pick<Design, 'fit' | 'zoom' | 'panX' | 'panY'>) {
  const scale = (design.fit === 'cover' ? Math.max : Math.min)(w / sourceW, h / sourceH) * design.zoom / 100;
  const width = sourceW * scale, height = sourceH * scale;
  return { x: (w - width) * design.panX / 100, y: (h - height) * design.panY / 100, width, height };
}
