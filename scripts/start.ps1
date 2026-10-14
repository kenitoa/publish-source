param([ValidateRange(1,65535)][int]$Port = 4173)
& (Join-Path $PSScriptRoot 'manage-server.ps1') -Action Start -Mode Source -Port $Port
exit $LASTEXITCODE
