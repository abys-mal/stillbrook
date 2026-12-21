import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { releaseBaseline } from './release-baseline.mjs';

test('release provenance requires the authorized clean tree and tolerates ignored development inputs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'stillbrook-git-'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const file = (name, content) => writeFile(join(root, name), content);
  try {
    git('init', '-b', 'main');
    git('config', 'user.name', 'Stillbrook fixture');
    git('config', 'user.email', 'fixture@example.invalid');
    await file('.gitignore', 'private.pack\n');
    await file('source.txt', 'reviewed\n');
    git('add', '.gitignore', 'source.txt');
    git('commit', '-m', 'Initialize disposable source');
    const base = git('rev-parse', 'HEAD');
    await file('private.pack', 'intentionally excluded');
    assert.equal(releaseBaseline(root), base);
    await file('unexpected.toml', 'new build input');
    assert.throws(() => releaseBaseline(root), /untracked/);
    await rm(join(root, 'unexpected.toml'));
    await file('source.txt', 'edited\n');
    assert.throws(() => releaseBaseline(root), /unstaged/);
    git('add', 'source.txt');
    assert.throws(() => releaseBaseline(root), /staged/);
    git('commit', '-m', 'Change main fixture');
    assert.throws(() => releaseBaseline(root, base), /approved release commit/);
    git('switch', '-c', 'other', base);
    assert.throws(() => releaseBaseline(root), /Use main/);
    assert.equal(releaseBaseline(root, base), base);
    await file('source.txt', 'conflicting content\n');
    git('add', 'source.txt');
    git('commit', '-m', 'Change other fixture');
    git('switch', 'main');
    assert.throws(() => git('merge', 'other'));
    assert.throws(() => releaseBaseline(root), /conflicted/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
