import { cp, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';

if (process.platform !== 'win32') throw new Error('Standalone Windows packaging requires PowerShell on Windows.');
const output = path.resolve('output/game');
const staged = path.join(output, 'standalone-' + Date.now());
const version = JSON.parse(await readFile('package.json', 'utf8')).version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('INVALID_PACKAGE_VERSION');
const archive = path.join(output, `회사키우기_실행본_v${version}.zip`);
const build = JSON.parse(await readFile('dist/offline-manifest.json', 'utf8')).version;
await mkdir(path.join(staged, 'scripts'), { recursive: true });
await cp('dist', path.join(staged, 'dist'), { recursive: true });
for (const filename of ['serve-static.mjs', 'play-built.ps1', 'manage-server.ps1']) await cp(path.join('scripts', filename), path.join(staged, 'scripts', filename));
for (const filename of ['stop.cmd', 'status.cmd']) await cp(filename, path.join(staged, filename));
await writeFile(path.join(staged, 'play.cmd'), '@echo off\r\nsetlocal\r\ncd /d "%~dp0"\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\\play-built.ps1" %*\r\nif errorlevel 1 pause\r\n');
await writeFile(path.join(staged, '실행안내.txt'), `회사키우기 ${version}\r\n빌드: ${build}\r\n압축을 풀고 play.cmd를 실행하세요. Node.js 22.13 이상이 필요합니다. 추가 패키지 설치나 빌드는 필요하지 않습니다.\r\n주소: http://127.0.0.1:4173/\r\nstatus.cmd는 이 실행본의 빌드·서버 상태를 표시합니다. stop.cmd는 이 폴더가 시작한 서버만 안전하게 종료합니다. 종료 전에 게임 저장 완료와 JSON 백업을 확인하세요.\r\n다른 빌드가 포트를 사용하면 그대로 연결하지 않습니다. 원래 실행본의 stop.cmd로 종료하거나 play.cmd -Port 4174로 다른 포트를 선택하세요. 포트가 바뀌면 브라우저 저장 위치도 달라집니다.\r\n설정에서 JSON 백업을 보관하세요. 사이트 주소나 브라우저를 바꾸면 백업을 가져와야 합니다.\r\n회사와 가상 재화는 브라우저에 저장됩니다. 실제 화폐 교환, 외부 금융 연결, 결제, 계정, 클라우드 동기화는 없습니다.\r\n`);
const files = {};
async function inventory(directory, prefix = '') {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) await inventory(path.join(directory, entry.name), name + '/');
    else { const bytes = await readFile(path.join(directory, entry.name)); files[name] = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }; }
  }
}
await inventory(staged);
const contents = { schema: 1, version, build, commit: process.env.GITHUB_SHA ?? null, files };
await writeFile(path.join(staged, 'package-contents.json'), JSON.stringify(contents, null, 2));
const literal = value => "'" + value.replaceAll("'", "''") + "'";
const temporaryArchive = archive + '.tmp-' + Date.now();
// Compress-Archive on Windows PowerShell writes backslashes into nested ZIP
// entry names. Create each entry from the forward-slash manifest key instead.
const command = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$staged = [IO.Path]::GetFullPath(${literal(staged)})
$destination = [IO.Path]::GetFullPath(${literal(archive)})
$temporary = [IO.Path]::GetFullPath(${literal(temporaryArchive)})
$output = [IO.Path]::GetFullPath(${literal(output)}) + [IO.Path]::DirectorySeparatorChar
if (-not $destination.StartsWith($output, [StringComparison]::OrdinalIgnoreCase) -or -not $temporary.StartsWith($output, [StringComparison]::OrdinalIgnoreCase)) { throw 'UNSAFE_ARCHIVE_DESTINATION' }
$manifest = [IO.File]::ReadAllText((Join-Path $staged 'package-contents.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json
$names = @($manifest.files.PSObject.Properties.Name) + @('package-contents.json')
$zip = [IO.Compression.ZipFile]::Open($temporary, [IO.Compression.ZipArchiveMode]::Create, [Text.Encoding]::UTF8)
try {
  foreach ($name in $names) {
    if ($name -match '(^/|(^|/)[.][.](/|$)|\\|:)') { throw 'UNSAFE_PACKAGE_PATH' }
    $source = [IO.Path]::GetFullPath((Join-Path $staged $name))
    if (-not $source.StartsWith(($staged + [IO.Path]::DirectorySeparatorChar), [StringComparison]::OrdinalIgnoreCase)) { throw 'UNSAFE_PACKAGE_SOURCE' }
    $entry = $zip.CreateEntry($name, [IO.Compression.CompressionLevel]::Optimal)
    $inputStream = [IO.File]::OpenRead($source)
    try {
      $entryStream = $entry.Open()
      try { $inputStream.CopyTo($entryStream) } finally { $entryStream.Dispose() }
    } finally { $inputStream.Dispose() }
  }
} finally { $zip.Dispose() }
Move-Item -LiteralPath $temporary -Destination $destination -Force
`;
await new Promise((resolve, reject) => {
  const child = spawn('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { stdio: 'inherit', windowsHide: true });
  child.on('error', reject); child.on('close', code => code === 0 ? resolve() : reject(new Error('GAME_ARCHIVE_FAILED')));
});
const bytes = await readFile(archive);
const evidence = { archive, staged, version, build, files: Object.keys(files).length + 1, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
await writeFile(path.join(output, 'package-report.json'), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence));
