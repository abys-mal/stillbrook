import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { Converter } from 'opencc-js/cn2t';
import { createServer } from 'vite';

const root = new URL('../', import.meta.url);
const file = (path) => new URL(path, root);
const vite = await createServer({
  root: fileURLToPath(root), configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, watch: null, ws: false },
});
const normalize = (value) => value.normalize('NFKC').replaceAll('犂', '犁').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const traditional = Converter({ from: 'cn', to: 't' });
const label = (value) => {
  const values = value.split('~').map((item) => item.trim());
  if (values.length !== 2 || values.some((item) => !item) || !/\p{Script=Han}/u.test(values[1])) throw Error('missing localized text: ' + value);
  return [...values, traditional(values[1])];
};
const editionIds = ['web', 'bsb', 'kjv', 'cuvs', 'cuvt'];
const completionEditions = ['web', 'cuvs', 'cuvt'];
const allowedTopics = new Set(['origins', 'exodus', 'history', 'prophets', 'wisdom', 'jesus', 'church', 'letters']);
const allowedKinds = new Set(['choice', 'boolean', 'sequence', 'matching', 'missing', 'identify']);
try {
  const { questions: legacy } = await vite.ssrLoadModule('/src/resources/quizzes.ts');
  const { toPassage, validPassage } = await vite.ssrLoadModule('/src/resources/model.ts');
  const { editionPassage } = await vite.ssrLoadModule('/src/bible/passages.ts');
  const { testamentOf } = await vite.ssrLoadModule('/src/bible/reference.ts');
  const editions = Object.fromEntries(await Promise.all(editionIds.map(async (id) => [
    id, JSON.parse(gunzipSync(await readFile(file('public/bible/' + id + '.pack')))),
  ])));
  const ids = new Set(legacy.map((item) => item.id));
  const prompts = [0, 1, 2].map((index) => new Set(legacy.map((item) => normalize(item.prompt[index]))));
  const additions = [];
  const problems = [];
  for (const source of ['quiz-facts', 'quiz-facts-nt', 'quiz-study', 'quiz-context', 'quiz-9f-history', 'quiz-9f-prophets', 'quiz-9f-gospels', 'quiz-9f-letters', 'quiz-9f-context']) {
    const rows = (await readFile(file('tools/content/' + source + '.txt'), 'utf8')).split(/\r?\n/);
    for (const [line, row] of rows.entries()) {
      if (!row.trim() || row.startsWith('#')) continue;
      try {
        const [id, topic, difficulty, references, prompt, choices, explanation, evidence, kind = 'choice', keys = '0', pairs, ...extra] = row.split('|');
        const level = Number(difficulty);
        if (!/^q[23]-[a-z0-9-]+$/.test(id) || ids.has(id) || !allowedTopics.has(topic) || ![1, 2, 3].includes(level) ||
          !allowedKinds.has(kind) || extra.length) throw Error('invalid ID, topic, difficulty or mode in ' + id);
        const refs = references.split(';').map(toPassage);
        if (!refs.length || !refs.every(validPassage)) throw Error('invalid Scripture reference');
        const item = {
          id, topic, level, kind, refs, prompt: label(prompt), options: choices.split(';').map(label),
          explanation: label(explanation), answer: keys.split(',').map(Number), ...(pairs ? { pairs: pairs.split(';').map(label) } : {}),
        };
        const multipart = kind === 'sequence' || kind === 'matching';
        if (item.options.length < 2 || item.options.length > 5 || item.answer.length !== (multipart ? item.options.length : 1) ||
          new Set(item.answer).size !== item.answer.length || item.answer.some((index) => !Number.isInteger(index) || index < 0 || index >= item.options.length) ||
          (kind === 'boolean' && item.options.length !== 2) || (kind === 'matching' && item.pairs?.length !== item.answer.length) ||
          (kind !== 'matching' && item.pairs)) throw Error('invalid answer, choice or pair');
        if (item.pairs && [0, 1, 2].some((index) => new Set(item.pairs.map((label) => normalize(label[index]))).size !== item.pairs.length)) {
          throw Error('duplicate match labels');
        }
        for (const [index, seen] of prompts.entries()) {
          if (seen.has(normalize(item.prompt[index]))) throw Error('duplicate question in locale ' + index);
          if (new Set(item.options.map((option) => normalize(option[index]))).size !== item.options.length) throw Error('duplicate choice');
        }
        const passage = (id) => refs.map((ref) => editionPassage(ref, id, 'en', editions[id]).text).join(' ');
        const [english, chinese] = evidence.split('~');
        if (!english || !normalize(passage('web')).includes(normalize(english))) throw Error('WEB evidence absent: ' + english + ' · checked text: ' + passage('web'));
        const missing = editionIds.find((edition) => refs.some((ref) => !normalize(editionPassage(ref, edition, 'en', editions[edition]).text)));
        if (missing) throw Error('Referenced Scripture is missing in ' + missing);
        if (chinese && !normalize(passage('cuvs')).includes(normalize(chinese))) throw Error('CUVS evidence absent: ' + chinese);
        if (kind === 'missing') {
          const correct = item.options[item.answer[0]];
          for (const [index, edition] of completionEditions.entries()) {
            if (!normalize(passage(edition)).includes(normalize(correct[index]))) throw Error('completion answer absent in ' + edition);
          }
        }
        ids.add(id);
        for (const [index, seen] of prompts.entries()) seen.add(normalize(item.prompt[index]));
        additions.push(item);
      } catch (error) { problems.push(source + ':' + (line + 1) + ' ' + row.split('|')[0] + ' · ' + error.message); }
    }
  }
  if (problems.length) throw Error(problems.join('\n'));
  if (!additions.length) throw Error('No quiz additions');
  const by = (items, key) => Object.fromEntries([...new Set(items.map(key))].sort().map((value) => [
    value, items.filter((item) => key(item) === value).length,
  ]));
  const all = [...legacy, ...additions];
  const manifest = JSON.parse(await readFile(file('src/resources/content-manifest.json'),'utf8')).datasets.quizzes;
  if (manifest.legacy !== legacy.length || manifest.count !== all.length) throw Error('Quiz manifest counts differ: ' + legacy.length + ' + ' + additions.length + ' = ' + all.length);
  const bytes = gzipSync(JSON.stringify({ version: 1, questions: additions }), { level: 9 });
  const destination = file('public/resources/quiz-enrichment.pack');
  const prior = await readFile(destination).catch((error) => { if (error.code !== 'ENOENT') throw error; });
  if (!prior?.equals(bytes)) {
    if (process.argv.includes('--check')) throw Error('The generated quiz pack is stale');
    await writeFile(destination, bytes);
  }
  console.log(JSON.stringify({
    original: legacy.length, added: additions.length, phase9f: additions.filter((item) => item.id.startsWith('q3-')).length, total: all.length, bytes: bytes.length,
    books: new Set(all.flatMap((item) => item.refs.map((ref) => ref.first.book))).size,
    testament: by(all, (item) => testamentOf(item.refs[0].first.book)),
    difficulty: by(all, (item) => item.level), topics: by(all, (item) => item.topic), modes: by(all, (item) => item.kind),
  }, null, 2));
} finally { await vite.close(); }

