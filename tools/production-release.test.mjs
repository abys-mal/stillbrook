import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { approvedCommit, installerTrust, productionDestination, releaseFiles, releaseVersion, signingCredentials, updaterManifest,
  validateProductionKey, verifyPublicDestination } from './production-release.mjs';

const repository = 'Example/stillbrook-public';
const destination = productionDestination({ repository });

test('requires explicit production configuration and never accepts the private development repository', () => {
  assert.throws(() => productionDestination({}), /approved public GitHub/);
  for (const value of ['abys-mal/STILLBROOK-DEV', 'https://github.com/example/stillbrook', 'owner/name?x=1']) {
    assert.throws(() => productionDestination({ repository: value }));
  }
  assert.throws(() => approvedCommit('.', ''), /exact reviewed/);
  assert.equal(destination.pagesBase, '/stillbrook-public/');
  assert.equal(productionDestination({ repository, pagesBase: '/' }).pagesBase, '/');
  assert.throws(() => productionDestination({ repository, pagesBase: '/different/' }), /base|pagesBase/);
});

test('pins the official v0.1.0 destination while production trust is owner-configured', async () => {
  const config = JSON.parse(await readFile('docs/production-release.json', 'utf8'));
  const target = productionDestination(config);
  assert.equal(target.repository, 'abys-mal/stillbrook');
  assert.equal(target.pagesBase, '/stillbrook/');
  assert.equal(target.endpoint, 'https://github.com/abys-mal/stillbrook/releases/latest/download/latest.json');
  assert.equal(target.portableUrl, 'https://github.com/abys-mal/stillbrook/releases/latest');
  const qa = await readFile('src-tauri/fixtures/update-public.txt', 'utf8');
  const key = validateProductionKey(config.updaterPublicKey, qa);
  assert.deepEqual(installerTrust(target, key).plugins.updater, {
    pubkey: config.updaterPublicKey, endpoints: [target.endpoint], requireSignedVersion: true,
  });
});

test('checks the official repository anonymously and rejects inaccessible or private targets', async () => {
  const request = async (url, options) => {
    assert.equal(url, 'https://api.github.com/repos/' + repository);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers, undefined);
    return Response.json({ full_name: repository, private: false, visibility: 'public' });
  };
  await verifyPublicDestination(destination, repository, request);
  await assert.rejects(verifyPublicDestination(destination, 'other/stillbrook', request), /official repository/);
  await assert.rejects(verifyPublicDestination(destination, undefined, async () =>
    Response.json({ full_name: repository, private: true, visibility: 'private' })), /public repository/);
  await assert.rejects(verifyPublicDestination(destination, undefined, async () =>
    new Response(null, { status: 404 })), /without authentication/);
});

test('keeps download names, version and trust configuration on the stable channel', async () => {
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  const version = pkg.version;
  const notes = await releaseVersion('.', version);
  assert.match(notes, /^# Stillbrook v/);
  await assert.rejects(releaseVersion('.', version + '-qa'), /stable release version/);
  await assert.rejects(releaseVersion('.', '999.0.0'), /must match/);
  const files = releaseFiles(version);
  assert.equal(files.portable, 'Stillbrook_' + version + '_x64-portable.exe');
  assert.equal(files.signature, files.installer + '.sig');
  const trust = installerTrust(destination, 'public-key-fixture');
  const base = 'https://github.com/' + repository + '/releases/';
  assert.deepEqual(trust.plugins.updater, { pubkey: 'public-key-fixture',
    endpoints: [base + 'latest/download/latest.json'], requireSignedVersion: true });
  assert.deepEqual(trust.plugins.stillbrookUpdates, { channel: 'stable', portableUrl: base + 'latest' });
  const manifest = updaterManifest(destination, version, notes, 'signature', new Date(0));
  assert.equal(manifest.version, version);
  assert.equal(manifest.pub_date, '1970-01-01T00:00:00.000Z');
  assert.deepEqual(manifest.platforms, { 'windows-x86_64': {
    signature: 'signature', url: base + 'download/v' + version + '/' + files.installer,
  } });
  assert.throws(() => updaterManifest(destination, version, notes, ' '), /signature is missing/);
});

test('requires key contents and password and rejects an inherited signing key path', () => {
  assert.throws(() => signingCredentials({}), /set its password/);
  const fixture = { TAURI_SIGNING_PRIVATE_KEY: ' disposable fixture ', TAURI_SIGNING_PRIVATE_KEY_PASSWORD: 'fixture password' };
  assert.throws(() => signingCredentials({ ...fixture, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' }), /set its password/);
  assert.throws(() => signingCredentials({ ...fixture, TAURI_SIGNING_PRIVATE_KEY_PATH: 'qa.key' }), /Clear any signing key path/);
  assert.equal(signingCredentials(fixture).TAURI_SIGNING_PRIVATE_KEY, 'disposable fixture');
});

test('rejects invalid, missing and known disposable updater public keys', async () => {
  const qa = (await readFile('src-tauri/fixtures/update-public.txt', 'utf8')).trim();
  assert.throws(() => validateProductionKey(null, qa), /\.key\.pub/);
  assert.throws(() => validateProductionKey(Buffer.from('private material').toString('base64'), qa), /not a Tauri/);
  assert.throws(() => validateProductionKey(qa, qa), /QA key/);
  const [, packet] = Buffer.from(qa, 'base64').toString('utf8').trim().split(/\r?\n/);
  const samePacket = Buffer.from('untrusted comment: minisign public key alternate comment\n' + packet + '\n').toString('base64');
  assert.throws(() => validateProductionKey(samePacket, qa), /QA key/);
});
