import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkDistribution, checkInventory, checkPrecache } from './check-release-content.mjs';

const policy = { prohibitedPaths: ['bible/featured-cuvt.pack'], prohibitedSha256: ['held'] };
const files = { 'index.html': 'index', 'assets/app.js': 'js', 'bible/web.pack': 'web' };

test('permits an exact approved inventory', () => {
  assert.deepEqual(checkInventory(files, files, policy), []);
  assert.deepEqual(checkPrecache('precache([{url:"index.html"},{url:"bible/web.pack"}])', files, policy), []);
});

test('reports extra files, changed bytes and removed approvals', () => {
  assert.deepEqual(checkInventory({ ...files, 'extra.pack': 'extra' }, {
    ...files, 'assets/app.js': 'old', 'yesterday.js': 'yesterday',
  }, policy), ['Changed bytes: assets/app.js', 'Unapproved file: extra.pack', 'Approved file missing: yesterday.js']);
});

test('rejects private derivatives and renamed copies even if included by mistake', () => {
  const stray = { 'public/bible/featured-cuvt.pack': 'repacked', 'packages/renamed.pack': 'held' };
  assert.deepEqual(checkInventory(stray, stray, policy), Object.keys(stray).map((path) => 'Private-only content: ' + path));
});

test('rejects unresolved, foreign and private precache URLs', () => {
  const worker = 'precache([{url:"index.html"},{url:"bible/featured-cuvt.pack"},{url:"https://elsewhere.test/cached"},{url:"missing.pack"}])';
  assert.deepEqual(checkPrecache(worker, { ...files, 'bible/featured-cuvt.pack': 'repacked' }, policy), [
    'Unapproved precache URL: bible/featured-cuvt.pack',
    'Unapproved precache URL: https://elsewhere.test/cached',
    'Unapproved precache URL: missing.pack',
  ]);
  assert.match(checkPrecache('unrecognized()', files, policy)[0], /Could not verify/);
});

test('applies exact cache coverage even when a worker only caches approved paths', () => {
  const worker = 'precache([{url:"index.html"},{url:"index.html"}])';
  assert.deepEqual(checkPrecache(worker, files, policy, { 'index.html': 'index', 'bible/web.pack': 'web' }), [
    'Duplicate Workbox precache entries.',
    'Approved file missing: bible/web.pack',
  ]);
});

test('accepts documented owner risk for exact files without approving prohibited material', () => {
  const digest = 'a'.repeat(64);
  const profile = {
    ...policy,
    schema: 2,
    primaryAudience: 'US',
    territories: ['worldwide'],
    approved: { public: { 'bible/kjv.pack': digest } },
    clearances: {
      kjv: { status: 'owner-authorized', reason: 'Retain the exact KJV', evidence: 'Notices',
        ownerDecision: 'Versioned owner decision', residualRisk: 'UK rights',
        files: { public: { 'bible/kjv.pack': digest } } },
      derivative: { status: 'prohibited', reason: 'Keep the superseded fixture out of the build', evidence: 'Notices' },
    },
  };
  assert.deepEqual(checkDistribution(profile), []);
  assert.match(checkDistribution({ ...profile, territories: ['US'] })[0], /worldwide/);
  const incomplete = structuredClone(profile);
  delete incomplete.clearances.kjv.residualRisk;
  assert.match(checkDistribution(incomplete)[0], /Retain the exact KJV/);
  const different = structuredClone(profile);
  different.approved.public['bible/kjv.pack'] = 'b'.repeat(64);
  assert.match(checkDistribution(different)[0], /provenance does not match/);
  assert.deepEqual(checkInventory({ 'renamed.pack': 'held' }, { 'renamed.pack': 'held' }, profile),
    ['Private-only content: renamed.pack']);
});
