import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';

const report = JSON.parse(await readFile(process.argv[2] ?? 'output/game/package-report.json', 'utf8'));
const actualHash = createHash('sha256').update(await readFile(report.archive)).digest('hex');
if (actualHash !== report.sha256) throw new Error('PACKAGE_ARCHIVE_HASH_MISMATCH');
const literal = value => "'" + value.replaceAll("'", "''") + "'";
const command = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead(${literal(report.archive)})
try {
  $manifestEntry = $zip.GetEntry('package-contents.json')
  if (-not $manifestEntry) { throw 'PACKAGE_MANIFEST_MISSING' }
  $reader = [IO.StreamReader]::new($manifestEntry.Open(), [Text.Encoding]::UTF8)
  try { $manifest = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
  if ($manifest.build -ne ${literal(report.build)}) { throw 'PACKAGE_BUILD_MISMATCH' }
  $checked = 0
  foreach ($entry in $zip.Entries) {
    if ($entry.FullName.EndsWith('/')) { continue }
    if ($entry.FullName -match '(^/|(^|/)[.][.](/|$)|\\|:)') { throw 'UNSAFE_PACKAGE_PATH' }
    if ($entry.FullName -eq 'package-contents.json') { continue }
    $expected = $manifest.files.PSObject.Properties[$entry.FullName].Value
    if (-not $expected -or $expected.bytes -ne $entry.Length) { throw 'PACKAGE_ENTRY_MISMATCH' }
    $stream = $entry.Open(); $sha = [Security.Cryptography.SHA256]::Create()
    try { $hash = ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-', '').ToLowerInvariant() }
    finally { $stream.Dispose(); $sha.Dispose() }
    if ($hash -ne $expected.sha256) { throw 'PACKAGE_CONTENT_HASH_MISMATCH' }
    $checked++
  }
  if ($checked -ne @($manifest.files.PSObject.Properties).Count) { throw 'PACKAGE_ENTRY_MISSING' }
  @{ status = 'PASS'; build = $manifest.build; checkedFiles = $checked; entries = $zip.Entries.Count } | ConvertTo-Json -Compress
} finally { $zip.Dispose() }
`;
const result = await new Promise((resolve, reject) => {
  let stdout = ''; let stderr = '';
  const child = spawn('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { windowsHide: true });
  child.stdout.on('data', chunk => { stdout += chunk.toString(); });
  child.stderr.on('data', chunk => { stderr += chunk.toString(); });
  child.on('error', reject); child.on('close', code => code === 0 ? resolve(JSON.parse(stdout.trim())) : reject(new Error('PACKAGE_VALIDATION_FAILED: ' + stderr)));
});
await writeFile(process.argv[3] ?? 'output/game/package-validation.json', JSON.stringify({ ...result, archive: report.archive, sha256: actualHash }, null, 2));
console.log(JSON.stringify(result));
