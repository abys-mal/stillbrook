import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, posix, resolve } from 'node:path';
import { checkInventory, inventory } from './check-release-content.mjs';
import { stageMplSource } from './stage-mpl-source.mjs';
import { approvedCommit, installerTrust, productionDestination, readJson, releaseFiles, releaseVersion,
  sha256, signingCredentials, target, updaterManifest, validateProductionKey, verifyPublicDestination } from './production-release.mjs';

function command(executable, args, options = {}) {
  const run = spawnSync(executable, args, { stdio: 'inherit', windowsHide: true, ...options });
  if (run.error) throw run.error;
  assert.equal(run.status, 0, 'Release preparation stopped at ' + executable + ' ' + args[0]);
}
const node = (path, ...args) => command(process.execPath, [path, ...args], { env: cleanEnv });
const exists = (path) => lstat(path).catch((error) => { if (error.code !== 'ENOENT') throw error; });
const json = (value) => JSON.stringify(value, null, 2) + '\n';
const hashFile = async (path) => sha256(await readFile(path));

const env = process.env;
const cleanEnv = Object.fromEntries(Object.entries(env).filter(([name]) =>
  !/^(?:TAURI_SIGNING_|VITE_|STILLBROOK_(?:WEB_BUILD|PWA_BASE))/i.test(name)));
assert(!env.TAURI_CONFIG, 'Unset inherited TAURI_CONFIG before preparing a stable release.');
const stage = process.argv[2];
assert(['build', 'sign'].includes(stage), 'Use prepare-stable-release.mjs build, then prepare-stable-release.mjs sign.');
const root = process.cwd();
const commit = approvedCommit(root, env.STILLBROOK_RELEASE_COMMIT);
const version = env.STILLBROOK_RELEASE_VERSION;
const notes = await releaseVersion(root, version);
const settings = await readJson('docs/production-release.json');
const destination = productionDestination(settings);
const pubkey = validateProductionKey(settings.updaterPublicKey, await readFile('src-tauri/fixtures/update-public.txt', 'utf8'));
node('tools/check-release-content.mjs', 'source');
node('tools/check-release-content.mjs', 'inputs');
assert.equal(process.platform, 'win32', 'Build the stable Windows artifacts on Windows.');
const work = resolve('.release', 'stable-work');
const output = resolve('.release', 'stable');
const candidate = join(work, 'candidate');
const source = join(work, 'source');
const archive = join(work, 'source.tar');
const cargoTarget = join(work, 'target');
const override = join(work, 'tauri.stable.conf.json');
const checkpoint = join(work, 'unsigned.json');
const files = releaseFiles(version);
const buildEnv = { ...cleanEnv, CARGO_TARGET_DIR: cargoTarget };
const build = { cwd: source, env: buildEnv };
const tauriCli = 'node_modules/@tauri-apps/cli/tauri.js';
assert(!(await exists(output)), 'Move the previous .release/stable draft aside first.');

if (stage === 'build') {
  await verifyPublicDestination(destination, env.GITHUB_REPOSITORY);
  await mkdir('.release', { recursive: true });
  assert(!(await exists(work)), 'Move the previous .release/stable-work directory aside first.');
  await mkdir(source, { recursive: true });
  command('git', ['archive', '--format=tar', '--output=' + archive, commit], { env: buildEnv });
  command('tar', ['-xf', archive, '-C', source], { env: buildEnv });
  const policy = await readJson(join(source, 'docs/release-content.json'));
  const archived = await inventory(source);
  delete archived['docs/release-content.json'];
  assert.deepEqual(checkInventory(archived, policy.approved.source, policy), [], 'The clean Git archive differs from the approved source inventory.');
  for (const [path, digest] of Object.entries(policy.approved.public)) {
    assert(path && !path.includes('\\') && !path.startsWith('/') && !path.startsWith('..') && posix.normalize(path) === path,
      'Invalid approved public input path: ' + path);
    const destinationFile = join(source, 'public', path);
    if (await exists(destinationFile)) continue;
    const input = join('public', path);
    assert((await lstat(input)).isFile(), 'Approved external input must be a regular file: ' + path);
    const bytes = await readFile(input);
    assert.equal(sha256(bytes), digest, 'Approved external input changed: ' + path);
    await mkdir(dirname(destinationFile), { recursive: true });
    await writeFile(destinationFile, bytes, { flag: 'wx' });
  }

  command(process.execPath, ['tools/check-release-content.mjs', 'inputs'], build);
  command('npm', ['ci', '--no-audit', '--no-fund'], { ...build, shell: true });
  command('npm', ['run', 'build:public'], { ...build, shell: true });
  await writeFile(override, json(installerTrust(destination, pubkey)), { flag: 'wx' });
  const tauri = [tauriCli, 'build', '--ci', '--target', target,
    '--config', 'src-tauri/tauri.public.conf.json', '--config', override];
  const release = join(cargoTarget, target, 'release');
  const executable = join(release, 'stillbrook.exe');
  const installer = join(release, 'bundle', 'nsis', files.installer);
  command(process.execPath, [...tauri, '--config', 'src-tauri/tauri.nsis.conf.json', '--bundles', 'nsis', '--', '--locked'], build);
  assert((await lstat(installer)).isFile(), 'Expected the versioned NSIS installer.');
  const installedExe = await hashFile(executable);
  command(process.execPath, [...tauri, '--features', 'portable', '--no-bundle', '--', '--locked'], build);
  assert.notEqual(await hashFile(executable), installedExe, 'Expected the separately compiled portable executable.');

  await mkdir(candidate);
  for (const [from, to] of [['LICENSE', 'LICENSE.txt'], ['THIRD-PARTY-NOTICES.txt', 'THIRD-PARTY-NOTICES.txt'],
    ['docs/CONTENT-LICENSES.md', 'CONTENT-LICENSES.md']]) {
    await copyFile(join(source, from), join(candidate, to));
  }
  await stageMplSource(source, work, candidate);
  await copyFile(installer, join(candidate, files.installer));
  await copyFile(executable, join(candidate, files.portable));
  await writeFile(join(candidate, 'release-notes.md'), notes);
  await writeFile(join(candidate, 'build.json'), json({
    version, commit, target, officialRepository: destination.repository, workflowRun: env.GITHUB_RUN_ID ?? null,
    node: process.version, runnerImage: env.ImageVersion ?? null,
    sourceArchiveSha256: await hashFile(archive), productionKeySha256: sha256(pubkey),
    lockfiles: { npm: await hashFile(join(source, 'package-lock.json')), cargo: await hashFile(join(source, 'src-tauri/Cargo.lock')) },
    artifacts: { installed: files.installer, portable: { file: files.portable, feature: 'portable', updates: 'check-only' } },
  }));
  await writeFile(checkpoint, json(await inventory(candidate)), { flag: 'wx' });
  console.log('Unsigned Windows artifacts staged. Run the separate signing step to verify and finalize them.');
} else {
  const secret = signingCredentials(env);
  await verifyPublicDestination(destination, env.GITHUB_REPOSITORY);
  const metadata = await readJson(join(candidate, 'build.json'));
  assert(metadata.commit === commit && metadata.version === version && metadata.officialRepository === destination.repository &&
    metadata.productionKeySha256 === sha256(pubkey) && metadata.sourceArchiveSha256 === await hashFile(archive),
    'The unsigned artifacts do not match this reviewed release.');
  const unsigned = await readJson(checkpoint);
  assert.deepEqual(await inventory(candidate), unsigned, 'The unsigned artifacts changed after preparation.');
  const installer = join(candidate, files.installer);
  assert((await lstat(installer)).size <= 256 * 1024 * 1024, 'The installer exceeds the app updater’s download limit.');
  const run = spawnSync(process.execPath, [tauriCli, 'signer', 'sign', '--app-version', version, installer], {
    ...build, env: { ...buildEnv, ...secret },
    stdio: 'ignore', windowsHide: true, timeout: 120_000,
  });
  assert(run.status === 0, 'Tauri signing failed. Check the production private key and its password.');
  const signature = (await readFile(join(candidate, files.signature), 'utf8')).trim();
  const manifest = join(candidate, 'latest.json');
  await writeFile(manifest, json(updaterManifest(destination, version, notes, signature)), { flag: 'wx' });

  // Use the same locked verifier as the installed app. No signing credentials reach Cargo.
  const receipt = join(work, 'signature-verified');
  assert(!(await exists(receipt)), 'A stale signature verification receipt exists. Use a fresh candidate.');
  command('cargo', ['test', '--locked', '--manifest-path', 'src-tauri/Cargo.toml', '--target', target,
    'verifies_staged_release_signature', '--', '--ignored'], {
    ...build, env: { ...buildEnv, TAURI_CONFIG: JSON.stringify({ build: { frontendDist: '../dist-public' } }),
      STILLBROOK_VERIFY_MANIFEST: manifest, STILLBROOK_VERIFY_INSTALLER: installer, STILLBROOK_VERIFY_CONFIG: override,
      STILLBROOK_VERIFY_RECEIPT: receipt },
  });
  assert.equal(await readFile(receipt, 'utf8'), 'verified', 'The native verifier did not validate the staged signature.');
  assert.deepEqual(await inventory(candidate, Object.keys(unsigned)), unsigned, 'Unsigned artifact bytes changed during signing.');
  for (const name of Object.keys(await inventory(candidate))) {
    const bytes = await readFile(join(candidate, name));
    assert(Object.values(secret).every((value) => !bytes.includes(value)), 'Signing material found in a staged artifact.');
  }
  const finalized = await inventory(candidate);
  assert.deepEqual(Object.keys(finalized).sort(), [...Object.keys(unsigned), files.signature, 'latest.json'].sort(),
    'Unexpected files in the release payload.');
  await writeFile(join(candidate, 'SHA256SUMS.txt'),
    Object.entries(finalized).map(([name, hash]) => hash + '  ' + name).join('\n') + '\n', { flag: 'wx' });
  await rename(candidate, output);
  console.log('Verified stable release artifacts are in ' + output + '.');
}
