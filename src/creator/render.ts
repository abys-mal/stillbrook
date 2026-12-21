import { dimensions, type Design } from './model';
import type { ArtAsset } from './library';
import { imageBox, layout, type VerseLayer } from './layout';

export function render(canvas: HTMLCanvasElement, design: Design, layers: VerseLayer[], backdrop?: HTMLImageElement, preview = false, source?: ArtAsset) {
  const [width, height] = dimensions(design);
  const factor = preview ? Math.min(1, 960 / Math.max(width, height)) : 1;
  const w = Math.round(width * factor), h = Math.round(height * factor);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('canvas');
  ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
  const isBright = design.overlayColor === '#ffffff';
  ctx.fillStyle = isBright ? '#e6e3d8' : '#263d34';
  ctx.fillRect(0, 0, width, height);
  if (backdrop?.naturalWidth) {
    const b = imageBox(width, height, backdrop.naturalWidth, backdrop.naturalHeight, design);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(backdrop, b.x, b.y, b.width, b.height);
  }
  const tint = isBright ? '255,255,255' : '0,0,0';
  ctx.fillStyle = 'rgba(' + tint + ',' + design.overlay / 100 + ')';
  ctx.fillRect(0, 0, width, height);
  if (design.gradient) {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, 'rgba(' + tint + ',0)');
    gradient.addColorStop(1, 'rgba(' + tint + ',' + design.gradient / 100 + ')');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }
  const art = layout(ctx, design, width, height, layers);
  ctx.fillStyle = design.color;
  ctx.textBaseline = 'middle';
  if (design.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,.56)';
    ctx.shadowBlur = Math.min(width, height) * .015 * factor;
    ctx.shadowOffsetY = Math.min(width, height) * .003 * factor;
  } else { ctx.shadowColor = 'transparent'; ctx.shadowBlur = ctx.shadowOffsetY = 0; }
  for (const mark of art.lines) {
    ctx.font = mark.font;
    ctx.textAlign = mark.direction;
    ctx.fillText(mark.text, mark.x, mark.y);
  }
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = ctx.shadowOffsetY = 0;
  if (source?.source) {
    const short = Math.min(width, height);
    ctx.font = '400 ' + (short * .021) + 'px Studio Sans, sans-serif';
    ctx.textAlign = 'center';
    const credit = source.credit + (source.license === 'Public domain' ? '' : ' · ' + source.license);
    const y = height - short * (design.format === 'phone' ? .072 : .042);
    ctx.fillStyle = 'rgba(20,29,25,.75)';
    const room = Math.min(ctx.measureText(credit).width, width * .85);
    ctx.fillRect((width - room) / 2 - short * .011, y - short * .015, room + short * .022, short * .03);
    ctx.fillStyle = '#fffdf4';
    ctx.fillText(credit, width / 2, y, width * .85);
  }
  return art;
}

export function encode(canvas: HTMLCanvasElement, mime: 'image/png' | 'image/jpeg', quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob?.type === mime ? resolve(blob) : reject(Error('encode')), mime, quality));
}
