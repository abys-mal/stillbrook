import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { cleanSpeech } from '../src/audio/speech-cleanup.ts';

const inputs = process.argv.slice(2);
if (!inputs.length) throw new Error('Pass paths to representative local MP3 or Ogg chapter samples.');
const rate = 32000;
const step = rate * .02;
const db = (level) => +(10 * Math.log10(Math.max(level, 1e-14))).toFixed(2);
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
try {
  const page = await browser.newPage();
  for (const path of inputs) {
    const encoded = (await readFile(path)).toString('base64');
    const decoded = await page.evaluate(async ({ value, rate }) => {
      const context = new OfflineAudioContext(1, 1, rate);
      const audio = await context.decodeAudioData(Uint8Array.from(atob(value), (char) => char.charCodeAt(0)).buffer);
      const evaluation = audio.getChannelData(0).slice(0, 80 * rate);
      const bytes = new Uint8Array(evaluation.buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return { duration: audio.duration, channels: audio.numberOfChannels, pcm: btoa(binary) };
    }, { value: encoded, rate });
    const bytes = Uint8Array.from(Buffer.from(decoded.pcm, 'base64'));
    const input = new Float32Array(bytes.buffer);
    const cleaned = cleanSpeech(input.slice(), rate);
    function levels(signal) {
      const rows = [];
      // Skip startup and trailing silence. Use the same windows before and after.
      for (let offset = rate / 2; offset + step < signal.length - rate / 2; offset += step) {
        let power = 0;
        for (let i = offset; i < offset + step; i++) power += signal[i] ** 2;
        rows.push(power / step);
      }
      return rows;
    }
    const original = levels(input);
    const processed = levels(cleaned);
    const sorted = original.filter((value) => value > 1e-10).sort((a, b) => a - b);
    const quiet = sorted[Math.floor(sorted.length * .24)];
    const voiced = sorted[Math.floor(sorted.length * .78)];
    function compare(using) {
      const windows = original.map((value, index) => using(value) ? index : -1).filter((index) => index >= 0);
      let before = 0;
      let after = 0;
      for (const index of windows) { before += original[index]; after += processed[index]; }
      return { originalDb: db(before / windows.length), changeDb: db(after) - db(before), windows: windows.length };
    }
    const f = (pair) => ({ ...pair, changeDb: +pair.changeDb.toFixed(2) });
    console.log(JSON.stringify({ chapter: path, seconds: +decoded.duration.toFixed(2), channels: decoded.channels,
      quiet: f(compare((value) => value > 1e-10 && value <= quiet)), voice: f(compare((value) => value >= voiced)) }));
  }
} finally { await browser.close(); }
