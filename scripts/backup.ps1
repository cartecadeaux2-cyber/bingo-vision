$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$dest = Join-Path $root "backups\$stamp"
New-Item -ItemType Directory -Path $dest -Force | Out-Null

$exclude = @("node_modules", "dist", "backups", ".git")
Get-ChildItem -Path $root -Force | Where-Object { $exclude -notcontains $_.Name } | ForEach-Object {
  Copy-Item -Path $_.FullName -Destination (Join-Path $dest $_.Name) -Recurse -Force
}

Write-Host "Sauvegarde : $dest"
