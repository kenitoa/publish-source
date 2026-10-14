param(
    [ValidateSet('Start', 'Status', 'Stop')][string]$Action = 'Start',
    [ValidateSet('Source', 'Built')][string]$Mode = 'Built',
    [ValidateRange(1, 65535)][int]$Port = 4173
)
$ErrorActionPreference = 'Stop'
$gameDirectory = Split-Path -Parent $PSScriptRoot
$serverUrl = 'http://127.0.0.1:' + $Port
$statePath = Join-Path $gameDirectory ('.company-idle/server-' + $Port + '.json')

function Read-ServerIdentity {
    try {
        $response = Invoke-WebRequest -Uri ($serverUrl + '/__company_idle/status') -UseBasicParsing -TimeoutSec 2
        if ($response.StatusCode -ne 200) { return $null }
        return ($response.Content | ConvertFrom-Json)
    } catch { return $null }
}
function Same-Directory([string]$left, [string]$right) {
    return [string]::Equals($left.TrimEnd('\', '/'), $right.TrimEnd('\', '/'), [StringComparison]::OrdinalIgnoreCase)
}
function Show-Identity($identity) {
    Write-Host ('실행 주소: ' + $serverUrl + '/')
    Write-Host ('실행 빌드: ' + $identity.build + ' / PID: ' + $identity.pid)
    Write-Host ('실행 경로: ' + $identity.distDirectory)
    Write-Host ('시작 시각(UTC): ' + $identity.startedAt)
}
try {
    if ($Action -eq 'Start') {
        $nodeExecutable = Get-Command node -ErrorAction SilentlyContinue
        if (-not $nodeExecutable) { throw 'Node.js 22.13 이상이 필요합니다. Node를 설치하고 다시 실행해 주세요.' }
        $nodeVersionText = (& $nodeExecutable.Source --version).Trim()
        if ($LASTEXITCODE -ne 0 -or $nodeVersionText -notmatch '^v(\d+)\.(\d+)\.(\d+)$') { throw 'Node 버전을 읽을 수 없습니다.' }
        $nodeVersion = [Version]::new([int]$Matches[1], [int]$Matches[2], [int]$Matches[3])
        if ($nodeVersion -lt [Version]'22.13.0') { throw ('현재 Node ' + $nodeVersion + '는 지원하지 않습니다. Node.js 22.13 이상이 필요합니다.') }
        Write-Host ('Node ' + $nodeVersion + ' / ' + $nodeExecutable.Source)
        if ($Mode -eq 'Source') {
            Set-Location -LiteralPath $gameDirectory
            $npmExecutable = Get-Command npm.cmd -ErrorAction SilentlyContinue
            if (-not $npmExecutable) { throw '소스 실행에는 Node와 함께 설치되는 npm.cmd가 필요합니다.' }
            if (-not (Test-Path -LiteralPath (Join-Path $gameDirectory 'node_modules'))) {
                & $npmExecutable.Source ci
                if ($LASTEXITCODE -ne 0) { throw '의존성 설치가 실패했습니다.' }
            }
            & $npmExecutable.Source run build
            if ($LASTEXITCODE -ne 0) { throw '게임 빌드가 실패했습니다. 기존 서버는 변경하지 않았습니다.' }
        }
    }
    $distDirectory = (Resolve-Path -LiteralPath (Join-Path $gameDirectory 'dist')).Path
    $manifest = Get-Content -LiteralPath (Join-Path $distDirectory 'offline-manifest.json') -Encoding UTF8 -Raw | ConvertFrom-Json
    if ($manifest.version -notmatch '^[a-f0-9]{16}$') { throw '빌드 식별자가 올바르지 않습니다. 정상 실행본을 다시 준비해 주세요.' }
    $identity = Read-ServerIdentity
    if ($Action -eq 'Status') {
        Write-Host ('이 실행본 빌드: ' + $manifest.version + ' / ' + $distDirectory)
        if (-not $identity) { Write-Host '이 포트에서 관리 가능한 회사키우기 서버를 찾지 못했습니다.'; exit 1 }
        Show-Identity $identity
        if ($identity.application -ne 'company-idle-game' -or $identity.host -ne '127.0.0.1' -or $identity.port -ne $Port -or -not (Same-Directory $identity.distDirectory $distDirectory)) { throw '다른 실행본의 서버입니다. 이 실행본으로 종료할 수 없습니다.' }
        if ($identity.build -ne $manifest.version) { Write-Host '실행 중인 서버와 이 폴더의 빌드가 다릅니다. 저장과 백업을 확인하고 stop.cmd 후 다시 실행하세요.'; exit 2 }
        exit 0
    }
    if ($Action -eq 'Stop') {
        Write-Host '게임의 저장 완료와 JSON 백업을 확인해 주세요. 종료는 브라우저 저장이나 회사 데이터를 삭제하지 않습니다.'
        if (-not $identity) { Write-Host '관리 가능한 회사키우기 서버가 실행 중이지 않습니다.'; exit 0 }
        if (-not (Test-Path -LiteralPath $statePath)) { throw '이 폴더의 서버 소유 기록이 없습니다. 다른 프로그램은 종료하지 않습니다.' }
        $record = Get-Content -LiteralPath $statePath -Encoding UTF8 -Raw | ConvertFrom-Json
        if ($identity.application -ne 'company-idle-game' -or $identity.host -ne '127.0.0.1' -or $identity.port -ne $Port -or -not (Same-Directory $identity.distDirectory $distDirectory) -or -not (Same-Directory $record.distDirectory $distDirectory) -or $identity.pid -ne $record.pid -or $identity.build -ne $record.build -or $identity.startedAt -ne $record.startedAt -or $record.token -notmatch '^[a-f0-9]{64}$') { throw '서버 소유 정보가 일치하지 않습니다. 다른 프로그램은 종료하지 않습니다.' }
        $response = Invoke-WebRequest -Uri ($serverUrl + '/__company_idle/stop') -Method Post -Headers @{ 'X-Company-Idle-Token' = $record.token } -UseBasicParsing -TimeoutSec 5
        if ($response.StatusCode -ne 202) { throw '안전한 서버 종료 요청이 거절되었습니다.' }
        Write-Host ('이 실행본의 서버 종료를 요청했습니다. PID: ' + $record.pid)
        exit 0
    }
    if ($identity) {
        if ($identity.application -ne 'company-idle-game' -or $identity.host -ne '127.0.0.1' -or $identity.port -ne $Port -or $identity.build -ne $manifest.version -or -not (Same-Directory $identity.distDirectory $distDirectory)) {
            Show-Identity $identity
            throw ('현재 포트의 서버는 이 실행본과 다릅니다. 원래 실행본의 stop.cmd로 종료하거나 -Port 4174로 별도 실행하세요. 포트를 바꾸면 저장 위치도 달라지므로 먼저 JSON 백업을 보관하세요. 필요한 빌드: ' + $manifest.version)
        }
    } else {
        $serverPath = Join-Path $PSScriptRoot 'serve-static.mjs'
        $process = Start-Process -FilePath $nodeExecutable.Source -ArgumentList @(('"' + $serverPath + '"'), $Port) -WorkingDirectory $gameDirectory -WindowStyle Hidden -PassThru
        for ($attempt = 0; $attempt -lt 40; $attempt++) {
            $identity = Read-ServerIdentity
            if ($identity -and $identity.pid -eq $process.Id -and $identity.application -eq 'company-idle-game' -and $identity.build -eq $manifest.version -and (Same-Directory $identity.distDirectory $distDirectory)) { break }
            $identity = $null
            if ($process.HasExited) { break }
            Start-Sleep -Milliseconds 250
        }
        if (-not $identity) { throw ('서버를 시작하지 못했습니다. ' + $Port + ' 포트의 다른 프로그램과 보안 설정을 확인하세요. 다른 프로그램을 자동 종료하지 않았습니다.') }
    }
    Show-Identity $identity
    if ($Port -ne 4173) { Write-Host '다른 포트는 별도 저장 위치입니다. 기존 회사는 JSON 백업으로 복구할 수 있습니다.' }
    if ($env:COMPANY_IDLE_NO_BROWSER -ne '1') { Start-Process ($serverUrl + '/') }
    exit 0
} catch {
    Write-Host $_.Exception.Message
    exit 1
}
