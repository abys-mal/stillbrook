import { chapterVerses, loadEdition } from '../bible/corpus';
import { publicAsset } from '../lib/public-asset';
import type { Language } from '../lib/profile';

const fonts = {
  'zh-Hans': '"Noto Serif SC", "Songti SC", SimSun, "Microsoft YaHei", serif',
  'zh-Hant': '"Noto Serif TC", "Songti TC", PMingLiU, "Microsoft JhengHei", serif',
};

export async function makeVerseImage(language: Exclude<Language, 'en'>): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 2560;
  canvas.height = 1440;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas-unavailable');
  const chineseEdition = language === 'zh-Hans' ? 'cuvs' : 'cuvt';
  const [web, chinese] = await Promise.all([loadEdition('web'), loadEdition(chineseEdition), document.fonts.ready]);
  const englishText = chapterVerses('web', web, 'PSA', 23).find(({ first }) => first === 2)?.text;
  const chineseText = chapterVerses(chineseEdition, chinese, 'PSA', 23).find(({ first }) => first === 2)?.text;
  if (!englishText || !chineseText) throw new Error('validation-verse-unavailable');
  context.fillStyle = '#29483e';
  context.fillRect(0, 0, 2560, 1440);
  context.strokeStyle = '#789483';
  context.lineWidth = 4;
  context.strokeRect(86, 86, 2388, 1268);
  context.fillStyle = '#f8f2e3';
  context.textAlign = 'center';
  context.font = '78px Georgia, serif';
  const english = englishText.split(/(?<=[.!?])\s+/);
  context.fillText(english[0], 1280, 535, 2100);
  if (english.length > 1) context.fillText(english.slice(1).join(' '), 1280, 643, 2100);
  context.font = '75px ' + fonts[language];
  context.fillText(chineseText, 1280, 830, 2100);
  context.font = '36px system-ui, sans-serif';
  context.fillText('Psalm 23:2 · WEB / CUV', 1280, 1050);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('png-encoding-failed')), 'image/png');
  });
}

export async function renderSamplePdf(canvas: HTMLCanvasElement): Promise<void> {
  const [{ getDocument, GlobalWorkerOptions }, { default: workerSrc }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  GlobalWorkerOptions.workerSrc = workerSrc;
  const document = getDocument({ url: publicAsset('samples/document.pdf'), useSystemFonts: true, useWasm: false });
  try {
    const page = await (await document.promise).getPage(1);
    const viewport = page.getViewport({ scale: 2 });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
  } finally {
    await document.destroy();
  }
}
