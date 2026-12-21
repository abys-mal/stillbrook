import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));

export async function stageMplSource(projectRoot, work, output) {
  const record = await readFile(join(projectRoot, 'docs', 'MPL-SOURCES.json'), 'utf8');
  const sources = JSON.parse(record);
  assert(Array.isArray(sources) && sources.length > 0, 'No MPL source inventory');
  const cache = join(process.env.CARGO_HOME ?? join(homedir(), '.cargo'), 'registry', 'cache');
  const registries = (await readdir(cache, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory()).map((entry) => join(cache, entry.name)).sort();
  const stage = join(work, 'mpl-sources');
  await mkdir(stage);
  const filenames = ['MPL-SOURCES.json'];
  await writeFile(join(stage, filenames[0]), record, { flag: 'wx' });
  for (const { name, version, sha256 } of sources) {
    assert(/^[\w-]+$/.test(name) && /^\d+\.\d+\.\d+$/.test(version) && /^[a-f0-9]{64}$/.test(sha256),
      'Invalid source identity in MPL inventory');
    const file = name + '-' + version + '.crate';
    let match;
    for (const registry of registries) {
      const candidate = await readFile(join(registry, file)).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (candidate && createHash('sha256').update(candidate).digest('hex') === sha256) {
        match = candidate;
        break;
      }
    }
    assert(match, 'Missing exact source for ' + file + '. Fetch locked dependencies before preparing artifacts.');
    await writeFile(join(stage, file), match, { flag: 'wx' });
    filenames.push(file);
  }
  execFileSync('tar', ['-czf', join(output, 'Stillbrook-MPL-sources.tar.gz'), '-C', stage, ...filenames],
    { stdio: 'inherit', windowsHide: true });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = resolve(process.argv[2] ?? join(project, '.cache', 'mpl-source-check'));
  await mkdir(output);
  await stageMplSource(project, output, output);
}
