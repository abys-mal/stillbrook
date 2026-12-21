import { execFileSync } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';

const git = (...args) => execFileSync('git', args, { maxBuffer: 8 * 1024 * 1024 }).toString('utf8');
const files = [...new Set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean))];
const rules = [
  ['private-key header', /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/],
  ['access token', /\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{30,}|AKIA[A-Z0-9]{16})\b/],
  ['embedded credential URL', /https?:\/\/[^\/\s:@]+:[^\/\s@]{8,}@/],
  ['secret assignment', /(?:signing_private_key|api_key|access_token|secret_key|signing_password)\s*[:=]\s*['"][^"'$\s]{16,}['"]/i],
];
const findings = [];
let bytes = 0;
let scanned = 0;
for (const file of files) {
  const details = await stat(file);
  bytes += details.size;
  if (/(?:^|\/)(?:\.env(?:\.|$)|backups?\/|node_modules\/|dist\/)|\.(?:pfx|p12|key|sqlite3|stillbrook|pem|msi)$/i.test(file)) {
    findings.push([file, 'private path or artifact']);
  }
  if (!/\.(?:[cm]?[jt]sx?|svelte|json5?|html?|md|txt|ya?ml|toml|ps1|py|rs|sql|svg|lock)$/i.test(file) && !file.endsWith('.gitignore')) continue;
  const content = await readFile(file, 'utf8');
  scanned++;
  for (const [name, pattern] of rules) {
    const match = pattern.exec(content);
    if (match) findings.push([file + ':' + content.slice(0, match.index).split('\n').length, name]);
  }
}
console.log(JSON.stringify({ candidateFiles: files.length, candidateBytes: bytes, textFilesScanned: scanned, findings,
  stagedPaths: git('ls-files', '-z', '--cached').split('\0').filter(Boolean).length }, null, 2));
if (findings.length) process.exitCode = 1;
