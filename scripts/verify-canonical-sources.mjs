import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const root = path.resolve('.');
const authority = JSON.parse(await readFile('src/content/generated/runtime-authority.json', 'utf8'));
const changed = [];
for (const [name, expected] of Object.entries(authority.sourceSha256)) {
  const target = path.resolve(root, name);
  if (!target.startsWith(root + path.sep)) throw new Error('INVALID_SOURCE_PATH');
  const actual = createHash('sha256').update(await readFile(target)).digest('hex');
  if (actual !== expected) changed.push(name);
}
const report = { status: changed.length === 0 ? 'PASS' : 'FAIL', scope: 'canonical-json-only', sources: Object.keys(authority.sourceSha256).length, changed, originals: 'Original PNG/PDF preservation is a separate local release gate.' };
await mkdir('output/game', { recursive: true });
await writeFile('output/game/canonical-preservation.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
if (changed.length > 0) process.exitCode = 1;
