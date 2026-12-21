import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { releaseBaseline } from './release-baseline.mjs';

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
export const target = 'x86_64-pc-windows-msvc';

function canonicalBase64(value) {
  return typeof value === 'string' && value.length > 0 && Buffer.from(value, 'base64').toString('base64') === value;
}

function publicKeyPacket(value) {
  const key = typeof value === 'string' ? value.trim() : '';
  assert(canonicalBase64(key), 'Set updaterPublicKey to the contents of the production .key.pub file.');
  const [comment, packet, extra] = Buffer.from(key, 'base64').toString('utf8').trimEnd().split(/\r?\n/);
  assert(comment.startsWith('untrusted comment: minisign public key') && canonicalBase64(packet) &&
    Buffer.from(packet, 'base64').length === 42 && Buffer.from(packet, 'base64').subarray(0, 2).toString() === 'Ed' &&
    extra === undefined, 'updaterPublicKey is not a Tauri updater public key.');
  return packet;
}

export function validateProductionKey(value, testKey) {
  assert.notEqual(publicKeyPacket(value), publicKeyPacket(testKey), 'The bundled QA key cannot be the production key.');
  return value.trim();
}

export function signingCredentials(env) {
  const privateKey = env.TAURI_SIGNING_PRIVATE_KEY?.trim();
  const password = env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD;
  assert(privateKey && password?.trim() && !env.TAURI_SIGNING_PRIVATE_KEY_PATH,
    'Set TAURI_SIGNING_PRIVATE_KEY to the production private key contents and set its password. Clear any signing key path.');
  return { TAURI_SIGNING_PRIVATE_KEY: privateKey, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password };
}

export function productionDestination(settings) {
  const repository = settings.repository;
  assert(typeof repository === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(repository),
    'Set repository in docs/production-release.json to the approved public GitHub owner/repository.');
  assert(repository.toLowerCase() !== 'abys-mal/stillbrook-dev', 'The development repository stays private. Select the clean official repository.');
  const slug = repository.split('/')[1];
  const defaultBase = '/' + slug + '/';
  const pagesBase = settings.pagesBase ?? defaultBase;
  assert(pagesBase === defaultBase || pagesBase === '/', 'pagesBase must match the GitHub repository path or / for a custom domain.');
  const releases = 'https://github.com/' + repository + '/releases/';
  return { repository, pagesBase, endpoint: releases + 'latest/download/latest.json', portableUrl: releases + 'latest',
    assets: releases + 'download/' };
}

export async function verifyPublicDestination(destination, gitHubRepository, request = fetch) {
  const expected = destination.repository.toLowerCase();
  assert(!gitHubRepository || gitHubRepository.toLowerCase() === expected,
    'Dispatch production preparation from the approved official repository.');
  // The updater must work for a client without a GitHub account or token.
  const response = await request('https://api.github.com/repos/' + destination.repository, {
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  assert(response?.ok, 'The official GitHub repository must be reachable without authentication.');
  const repo = await response.json();
  assert(repo.private === false && repo.visibility === 'public' && repo.full_name?.toLowerCase() === expected,
    'The configured GitHub repository is not the approved public repository.');
}

export function approvedCommit(root, requested) {
  assert(/^[a-f0-9]{40}$/.test(requested ?? ''), 'Supply the exact reviewed 40-character commit in STILLBROOK_RELEASE_COMMIT.');
  return releaseBaseline(root, requested);
}

export async function releaseVersion(root, version) {
  assert(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version ?? ''), 'Supply a stable release version, such as 0.1.0.');
  const [pkg, lock, tauri, cargo, cargoLock] = await Promise.all([
    readJson(join(root, 'package.json')), readJson(join(root, 'package-lock.json')),
    readJson(join(root, 'src-tauri/tauri.conf.json')),
    readFile(join(root, 'src-tauri/Cargo.toml'), 'utf8'), readFile(join(root, 'src-tauri/Cargo.lock'), 'utf8'),
  ]);
  assert([pkg.version, lock.version, lock.packages?.['']?.version, tauri.version,
    cargo.match(/^version = "([^"]+)"/m)?.[1],
    cargoLock.match(/^\[\[package\]\]\r?\nname = "stillbrook"\r?\nversion = "([^"]+)"/m)?.[1],
  ].every((value) => value === version), 'Release version must match package.json, package-lock.json, Cargo.toml, Cargo.lock and tauri.conf.json.');
  const notes = (await readFile(join(root, 'docs/release-notes', version + '.md'), 'utf8').catch(() => '')).replaceAll('\r\n', '\n');
  assert(notes.startsWith('# Stillbrook v' + version + '\n') && notes.trim().includes('\n'),
    'Write docs/release-notes/' + version + '.md with the matching Stillbrook version heading.');
  return notes;
}

export function releaseFiles(version) {
  const name = 'Stillbrook_' + version + '_x64';
  return { installer: name + '-setup.exe', portable: name + '-portable.exe', signature: name + '-setup.exe.sig' };
}

export function updaterManifest(destination, version, notes, signature, publishedAt = new Date()) {
  assert(signature.trim(), 'The installer updater signature is missing.');
  return { version, notes, pub_date: publishedAt.toISOString(), platforms: { 'windows-x86_64': {
    signature, url: destination.assets + 'v' + version + '/' + encodeURIComponent(releaseFiles(version).installer),
  } } };
}

export function installerTrust(destination, pubkey) {
  return {
    build: { beforeBuildCommand: '' },
    bundle: { createUpdaterArtifacts: false },
    plugins: {
      updater: { pubkey, endpoints: [destination.endpoint], requireSignedVersion: true },
      stillbrookUpdates: { channel: 'stable', portableUrl: destination.portableUrl },
    },
  };
}
