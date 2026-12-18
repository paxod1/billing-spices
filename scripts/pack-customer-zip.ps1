param(
  [string]$Brand = 'trinty'
)

$ErrorActionPreference = 'Stop'
$RepoDir = Split-Path -Parent $PSScriptRoot
$OutDir  = Join-Path $RepoDir 'dist-zip'
if (!(Test-Path -LiteralPath $OutDir)) {
  New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}

$ZipName = if ($Brand -eq 'trinty') { 'TrintyGroup-ERP.zip' } else { 'IsraSpices-ERP.zip' }
$ZipPath = Join-Path $OutDir $ZipName
if (Test-Path -LiteralPath $ZipPath) {
  Remove-Item -Force -LiteralPath $ZipPath
}

$TempStage = Join-Path $env:TEMP ("erp-pack-" + [Guid]::NewGuid().ToString('N'))
$StageRoot = Join-Path $TempStage ($ZipName -replace '\.zip$', '')
New-Item -ItemType Directory -Path $StageRoot -Force | Out-Null

try {
  # Use robocopy to copy clean source without node_modules, .next, .git, dist-zip, or local DBs
  $rcArgs = @(
    $RepoDir, $StageRoot, '/E',
    '/XD', 'node_modules', '.next', '.next-desktop', '.git', 'dist-zip', 'dist', 'runtime',
    '/XF', '*.db', '*.db-journal', '*.db.bak', '.env', 'brand.local.json', '*.tsbuildinfo', '*.log'
  )
  & robocopy @rcArgs | Out-Null
  if ($LASTEXITCODE -gt 7) {
    throw "robocopy failed with exit code $LASTEXITCODE"
  }

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::CreateFromDirectory($StageRoot, $ZipPath)
  $sizeKb = [Math]::Round((Get-Item -LiteralPath $ZipPath).Length / 1KB, 1)
  Write-Output "Created customer ZIP package: $ZipPath ($sizeKb KB)"
} finally {
  Remove-Item -Recurse -Force -LiteralPath $TempStage -ErrorAction SilentlyContinue
}
