import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

export function releaseBaseline(root, expected) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  const commit = git('rev-parse', '--verify', 'HEAD^{commit}');
  if (expected) assert(/^[0-9a-f]{40}$/.test(expected) && commit === expected, 'HEAD must match the approved release commit.');
  else assert.equal(git('rev-parse', '--abbrev-ref', 'HEAD'), 'main', 'Use main or supply the approved release commit.');
  const status = git('status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none');
  assert(!status, 'Release preparation requires a clean index and working tree. Review staged, unstaged, untracked or conflicted files.\n' + status.slice(0, 1500));
  return commit;
}
