import { chromium } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const icons = join(root, 'public', 'icons');
const native = join(root, 'src-tauri', 'icons');
const svg = await readFile(join(icons, 'stillbrook-symbol.svg'), 'utf8');
const glyph = svg.match(/<g [\s\S]+<\/g>/)?.[0];
if (!glyph) throw Error('Missing the Stillbrook symbol group.');
const green = '#25483b';
const ivory = '#fbf4df';

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
try {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });
  async function render(size, maskable = false) {
    await page.setViewportSize({ width: size, height: size });
    const background = maskable
      ? '<rect width="64" height="64" fill="' + green + '"/>'
      : '<rect x="1" y="1" width="62" height="62" rx="15" fill="' + green + '"/>';
    const scale = maskable ? 'translate(7 4) scale(.78)' : 'translate(2 0) scale(.94)';
    const art = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="' +
      size + '" height="' + size + '">' + background + '<g transform="' + scale + '">' +
      glyph.replace('#284c3f', ivory) + '</g></svg>';
    await page.setContent('<style>html,body{margin:0}svg{display:block}</style>' + art);
    return page.screenshot({ omitBackground: true });
  }
  for (const size of [32, 192, 512]) await writeFile(join(icons, 'stillbrook-' + size + '.png'), await render(size));
  await writeFile(join(icons, 'stillbrook-maskable-512.png'), await render(512, true));
  await writeFile(join(native, 'icon.png'), await render(512));
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const pngs = [];
  for (const size of sizes) pngs.push(await render(size));
  const index = Buffer.alloc(6 + 16 * sizes.length);
  index.writeUInt16LE(1, 2);
  index.writeUInt16LE(sizes.length, 4);
  let offset = index.length;
  for (const [i, size] of sizes.entries()) {
    const row = 6 + 16 * i;
    index[row] = index[row + 1] = size === 256 ? 0 : size;
    index.writeUInt16LE(1, row + 4);
    index.writeUInt16LE(32, row + 6);
    index.writeUInt32LE(pngs[i].length, row + 8);
    index.writeUInt32LE(offset, row + 12);
    offset += pngs[i].length;
  }
  await writeFile(join(native, 'icon.ico'), Buffer.concat([index, ...pngs]));
} finally { await browser.close(); }
const font = spawnSync('python', [join(root, 'tools', 'outline_wordmark.py')], { stdio: 'inherit' });
if (font.status !== 0) throw Error('Could not render the editable wordmark outlines.');

