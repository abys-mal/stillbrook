import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const policyPath = 'docs/release-content.json';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

function restricted(path, digest, policy) {
  const asset = path.replace(/^public\//i, '').toLowerCase();
  return policy.prohibitedPaths.includes(asset) || policy.prohibitedSha256.includes(digest);
}

export function checkInventory(files, approved, policy) {
  const errors = [];
  for (const [path, digest] of Object.entries(files)) {
    if (restricted(path, digest, policy)) errors.push('Private-only content: ' + path);
    else if (approved[path] !== digest) {
      errors.push((Object.hasOwn(approved, path) ? 'Changed bytes: ' : 'Unapproved file: ') + path);
    }
  }
  for (const path of Object.keys(approved)) if (!Object.hasOwn(files, path)) errors.push('Approved file missing: ' + path);
  return errors;
}

export function precachePaths(worker) {
  return [...worker.matchAll(/\burl\s*:\s*["']([^"']+)["']/g)].map(([, url]) => url.replace(/^\.\//, ''));
}

export function checkPrecache(worker, files, policy, approved) {
  const paths = precachePaths(worker);
  if (!paths.includes('index.html')) return ['Could not verify the Workbox precache entries in sw.js.'];
  const errors = [];
  if (new Set(paths).size !== paths.length) errors.push('Duplicate Workbox precache entries.');
  for (const path of paths) {
    if (!Object.hasOwn(files, path) || restricted(path, files[path], policy)) errors.push('Unapproved precache URL: ' + path);
  }
  if (approved) errors.push(...checkInventory(Object.fromEntries(paths.map((path) => [path, files[path]])), approved, policy));
  return errors;
}

export function checkDistribution(policy) {
  const issues = [];
  if (policy.schema !== 2 || policy.territories?.length !== 1 || policy.territories[0] !== 'worldwide' ||
      policy.primaryAudience !== 'US') issues.push('GitHub distribution must explicitly cover worldwide access and identify the primary US audience.');
  for (const [id, entry] of Object.entries(policy.clearances)) {
    const permitted = entry.status === 'cleared' || (entry.status === 'owner-authorized' && entry.ownerDecision && entry.residualRisk);
    if (!entry.evidence || !entry.reason || (entry.status !== 'prohibited' && !permitted)) {
      issues.push(id + ' — ' + entry.reason);
    }
    if (entry.status === 'prohibited' && entry.files) issues.push(id + ' must use the prohibition lists.');
    for (const [scope, files] of Object.entries(entry.files ?? {})) {
      for (const [path, digest] of Object.entries(files)) {
        if (!/^[a-f0-9]{64}$/.test(digest) || policy.approved[scope]?.[path] !== digest || restricted(path, digest, policy)) {
          issues.push(id + ' provenance does not match the approved ' + scope + ' inventory: ' + path);
        }
      }
    }
  }
  return issues;
}

export async function inventory(directory, paths) {
  if (!paths) {
    paths = (await readdir(directory, { recursive: true, withFileTypes: true }))
      .filter((entry) => !entry.isDirectory())
      .map((entry) => relative(directory, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
  }
  const entries = [];
  for (const path of [...paths].sort()) {
    const full = join(directory, path);
    if (!(await lstat(full)).isFile()) throw Error('Release inventory requires a regular file: ' + path);
    entries.push([path, hash(await readFile(full))]);
  }
  return Object.fromEntries(entries);
}

export async function assess(root, stage, policy) {
  if (!['inputs', 'output', 'pages', 'source'].includes(stage)) throw Error('Use inputs, output, pages, or source.');
  const errors = checkDistribution(policy);
  const scopes = stage === 'inputs' ? ['public'] : stage === 'output' || stage === 'pages' ? ['public', stage] : ['source'];
  for (const scope of scopes) {
    const approved = policy.approved[scope] ?? {};
    if (!Object.keys(approved).length) errors.push('No approved ' + scope + ' inventory.');
    const directory = scope === 'public' ? resolve(root, 'public') : scope === 'output' ? resolve(root, 'dist-public') : scope === 'pages' ? resolve(root, 'dist-pages') : root;
    let paths;
    if (scope === 'source') {
      const unstaged = execFileSync('git', ['diff', '--no-ext-diff', '--name-only', '-z', '--'], {
        cwd: root, maxBuffer: 4 * 1024 * 1024,
      }).toString('utf8').split('\0').filter(Boolean);
      if (unstaged.length) errors.push('Git index and working files differ for: ' + unstaged.slice(0, 8).join(', '));
      paths = [...new Set(execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
        cwd: root, maxBuffer: 4 * 1024 * 1024,
      }).toString('utf8').split('\0'))].filter((path) => path && path !== policyPath);
    }
    const files = await inventory(directory, paths);
    const issues = checkInventory(files, approved, policy);
    errors.push(...issues.filter((issue) => issue.startsWith('Private-only')));
    const other = issues.filter((issue) => !issue.startsWith('Private-only'));
    if (other.length) errors.push(other.slice(0, 8).join('\n') + (other.length > 8 ? '\n… and ' + (other.length - 8) + ' other inventory differences.' : ''));
    if (scope === 'output' || scope === 'pages') {
      if (!Object.hasOwn(files, 'sw.js')) errors.push('The built service worker is missing.');
      const precache = policy.approved.precache?.[scope];
      if (!precache || !Object.keys(precache).length) errors.push('No approved ' + scope + ' precache inventory.');
      else if (Object.hasOwn(files, 'sw.js')) {
        errors.push(...checkPrecache(await readFile(join(directory, 'sw.js'), 'utf8'), files, policy, precache));
      }
    }
  }
  return errors;
}

async function main() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const policy = JSON.parse(await readFile(join(root, policyPath), 'utf8'));
  const errors = await assess(root, process.argv[2] || 'inputs', policy);
  if (errors.length) throw Error('Stillbrook public release blocked.\n' + errors.join('\n'));
  console.log('Stillbrook public release inventory matches the approved policy.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
