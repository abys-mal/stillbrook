import { describe, expect, it } from 'vitest';
import { imageBox, layout, wrap, type VerseLayer } from '../../src/creator/layout';
import { applyTemplate, creatorLink, defaults, dimensions, formats, routePassage, validDimensions } from '../../src/creator/model';

describe('verse image layout', () => {
  it('keeps Chinese bracket pairs and punctuation together and preserves graphemes', () => {
    const width = (text: string) => [...text].length;
    const text = '主说：「我与你同行。」我必平安。';
    const lines = wrap(text, 5, width, true);
    expect(lines.join('')).toBe(text);
    expect(lines.every((line) => !/^[：。」]/u.test(line) && !/「$/u.test(line))).toBe(true);
    expect(wrap('a\u0301bcde', 2, width, false)[0]).toBe('a\u0301');
  });

  it('fits bilingual text in the safe area and refuses tiny, clipped text', () => {
    const fake: Pick<CanvasRenderingContext2D, 'font' | 'measureText'> = {
      font: '',
      measureText(text) { return { width: [...text].length * Number(this.font.match(/([\d.]+)px/)?.[1]) * .55 } as TextMetrics; },
    };
    const design = applyTemplate({ ...defaults, format: 'phone' }, 'bilingual');
    const content: VerseLayer[] = [
      { language: 'en', chinese: false, reference: 'Psalm 23:1–2 · WEB', text: 'Yahweh is my shepherd. He leads me beside still waters.' },
      { language: 'zh-Hant', chinese: true, reference: '詩篇 23:1–2 · CUV', text: '耶和華是我的牧者，我必不致缺乏。' },
    ];
    const output = layout(fake, design, ...formats.phone, content);
    expect(output.overflow).toBe(false);
    expect(output.box.y).toBeGreaterThanOrEqual(formats.phone[1] * .18);
    expect(output.box.y + output.box.h).toBeLessThanOrEqual(formats.phone[1] * .85);
    expect(output.lines.map(({ text }) => text).join(' ')).toMatch(/shepherd.*牧者/u);
    expect(layout(fake, design, ...formats.phone, [{ ...content[0], text: 'word '.repeat(800) }]).overflow).toBe(true);
  });

  it('crops without distortion and honors fit, zoom, and pan', () => {
    expect(imageBox(100, 100, 200, 100, { fit: 'cover', zoom: 100, panX: 100, panY: 0 }))
      .toEqual({ x: -100, y: 0, width: 200, height: 100 });
    expect(imageBox(100, 100, 200, 100, { fit: 'contain', zoom: 150, panX: 50, panY: 50 }))
      .toEqual({ x: -25, y: 12.5, width: 150, height: 75 });
  });

  it('keeps passage and output size across template changes and validates limits and links', () => {
    const design = applyTemplate({ ...defaults, format: 'uhd' }, 'classic');
    expect(dimensions(design)).toEqual([3840, 2160]);
    expect(design.passage).toEqual(defaults.passage);
    expect(validDimensions(4096, 4096)).toBe(false);
    expect(validDimensions(480, 4096)).toBe(true);
    expect(validDimensions(479, 500)).toBe(false);
    expect(routePassage(creatorLink(design.passage, 'cuvt'))).toEqual({ passage: design.passage, edition: 'cuvt' });
    expect(routePassage('#/creator?start=JHN.3.18&end=JHN.3.16')).toBeUndefined();
  });
});
