param(
  [string]$Brand = 'trinty'
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$RepoDir    = Split-Path -Parent $PSScriptRoot
$RuntimeDir = Join-Path $RepoDir 'runtime'
$NodeDir    = Join-Path $RuntimeDir 'node'
$NodeExe    = Join-Path $NodeDir 'node.exe'

if (!(Test-Path -LiteralPath (Join-Path $RepoDir 'package.json'))) {
  throw "package.json not found in $RepoDir. Please run inside the extracted ERP folder."
}

# 1. Ensure Node.js is available (use local portable runtime if not installed globally)
if (Test-Path -LiteralPath $NodeExe) {
  $env:PATH = "$NodeDir;$env:PATH"
} elseif (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host ''
  Write-Host '[1/3] Node.js not found on this laptop. Downloading portable Node.js v22 LTS...' -ForegroundColor Yellow
  if (!(Test-Path -LiteralPath $RuntimeDir)) {
    New-Item -ItemType Directory -Path $RuntimeDir -Force | Out-Null
  }

  $nodeVer = 'v22.12.0'
  $arch = if ([Environment]::Is64BitOperatingSystem) { 'win-x64' } else { 'win-x86' }
  $zipUrl = "https://nodejs.org/dist/$nodeVer/node-$nodeVer-$arch.zip"
  $tempZip = Join-Path $env:TEMP "node-$nodeVer-$arch.zip"
  $tempExtract = Join-Path $env:TEMP ("node-extract-" + [Guid]::NewGuid().ToString('N'))

  try {
    Invoke-WebRequest -Uri $zipUrl -OutFile $tempZip -UseBasicParsing
    Expand-Archive -Path $tempZip -DestinationPath $tempExtract -Force
    $innerFolder = Join-Path $tempExtract "node-$nodeVer-$arch"
    if (Test-Path -LiteralPath $NodeDir) {
      Remove-Item -Recurse -Force -LiteralPath $NodeDir
    }
    Move-Item -LiteralPath $innerFolder -Destination $NodeDir -Force
    $env:PATH = "$NodeDir;$env:PATH"
    Write-Host "Portable Node.js installed to $NodeDir" -ForegroundColor Green
  } finally {
    Remove-Item -Force -LiteralPath $tempZip -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force -LiteralPath $tempExtract -ErrorAction SilentlyContinue
  }
}

Write-Host ('Node.js ready: ' + (& node -v)) -ForegroundColor Cyan

# 1b. Stop any currently running instance for this brand before updating packages/Prisma
$StopScript = Join-Path $PSScriptRoot 'stop-desktop.ps1'
if (Test-Path -LiteralPath $StopScript) {
  & powershell -NoProfile -ExecutionPolicy Bypass -File $StopScript -Brand $Brand 2>$null | Out-Null
}

# 2. Install root, backend & frontend dependencies
Write-Host '[2/3] Installing application dependencies (preserve any existing data)...' -ForegroundColor Yellow
Push-Location $RepoDir
try {
  cmd /c "npm run install:all"
  if ($LASTEXITCODE -ne 0) {
    throw "npm run install:all exited with code $LASTEXITCODE"
  }
} finally {
  Pop-Location
}

# 3. Create brand config, non-destructive DB init & Desktop shortcut
Write-Host "[3/3] Creating Desktop icon and isolated SQLite database for brand '$Brand'..." -ForegroundColor Yellow
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'create-desktop-icon.ps1') -Brand $Brand
if ($LASTEXITCODE -ne 0) {
  throw "create-desktop-icon.ps1 exited with code $LASTEXITCODE"
}
