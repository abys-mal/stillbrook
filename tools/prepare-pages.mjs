import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { approvedCommit, productionDestination, readJson, releaseVersion, verifyPublicDestination } from './production-release.mjs';

const env = process.env;
approvedCommit(process.cwd(), env.STILLBROOK_RELEASE_COMMIT);
await releaseVersion(process.cwd(), env.STILLBROOK_RELEASE_VERSION);
const destination = productionDestination(await readJson('docs/production-release.json'));
const configuredBase = env.STILLBROOK_PAGES_BASE_PATH;
if (configuredBase !== undefined) {
  assert.equal(configuredBase.replace(/\/$/, '') + '/', destination.pagesBase,
    'GitHub Pages base path differs from the approved production configuration.');
}
const childEnv = Object.fromEntries(Object.entries(env).filter(([name]) => !/^(?:TAURI_SIGNING_|VITE_)/i.test(name)));
function run(executable, args) {
  const result = spawnSync(executable, args, { env: childEnv, stdio: 'inherit', windowsHide: true,
    shell: process.platform === 'win32' && executable === 'npm' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'Pages preparation stopped at ' + executable + ' ' + args[0]);
}
run(process.execPath, ['tools/check-release-content.mjs', 'source']);
run(process.execPath, ['tools/check-release-content.mjs', 'inputs']);
await verifyPublicDestination(destination, env.GITHUB_REPOSITORY);
childEnv.STILLBROOK_WEB_BUILD = 'pages';
childEnv.STILLBROOK_PWA_BASE = destination.pagesBase;
run('npm', ['run', 'prebuild']);
run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', 'dist-pages']);
run(process.execPath, ['tools/check-release-content.mjs', 'pages']);
