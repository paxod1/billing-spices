param(
  [string]$Brand = 'isra',
  [string]$CompanyName = '',
  [string]$Address = '',
  [string]$Phone = '',
  [string]$Email = '',
  [string]$Gstin = ''
)

$ErrorActionPreference = 'Stop'

$RepoDir    = Split-Path -Parent $PSScriptRoot
$NodeDir    = Join-Path $RepoDir 'runtime\node'
if (Test-Path -LiteralPath (Join-Path $NodeDir 'node.exe')) {
  $env:PATH = "$NodeDir;$env:PATH"
}
$BrandsFile = Join-Path $PSScriptRoot 'brands.json'
$BrandsJson = Get-Content -LiteralPath $BrandsFile -Raw | ConvertFrom-Json
$Preset     = $BrandsJson.$Brand
if (-not $Preset) {
  throw "Unknown brand preset '$Brand'. Available: isra, trinty"
}

$ActiveCompany   = if ($CompanyName) { $CompanyName } else { [string]$Preset.companyName }
$SafeSlug        = ($ActiveCompany -replace '[^a-zA-Z0-9]', '')
$DataDirName     = if ($CompanyName) { "${SafeSlug}_SQL" } else { [string]$Preset.dataDirName }
$DbFileName      = if ($CompanyName) { ($ActiveCompany.ToLower() -replace '[^a-z0-9]+', '_') + '.db' } else { [string]$Preset.dbFileName }
$ShortcutTitle   = if ($CompanyName) { "$ActiveCompany ERP" } else { [string]$Preset.shortcutName }

$BrandPayload = @{
  key          = $Brand
  companyName  = $ActiveCompany
  tagline      = [string]$Preset.tagline
  subTagline   = if ($CompanyName) { "$ActiveCompany • Spice ERP" } else { [string]$Preset.subTagline }
  address      = if ($Address) { $Address } else { [string]$Preset.address }
  phone        = if ($Phone) { $Phone } else { [string]$Preset.phone }
  email        = if ($Email) { $Email } else { [string]$Preset.email }
  gstin        = if ($Gstin) { $Gstin } else { [string]$Preset.gstin }
  shortcutName = $ShortcutTitle
  dataDirName  = $DataDirName
  dbFileName   = $DbFileName
  apiPort      = if ($Preset.apiPort) { [int]$Preset.apiPort } else { 4700 }
  webPort      = if ($Preset.webPort) { [int]$Preset.webPort } else { 3700 }
  cookieName   = if ($Preset.cookieName) { [string]$Preset.cookieName } else { ($ActiveCompany.ToLower() -replace '[^a-z0-9]+', '_') + '_session' }
}

$LocalBrandFile = Join-Path $RepoDir 'brand.local.json'
if ($Brand -ne 'isra' -or $CompanyName) {
  $BrandPayload | ConvertTo-Json | Set-Content -LiteralPath $LocalBrandFile -Encoding UTF8
  Write-Output "Configured local brand override: $LocalBrandFile ($ActiveCompany)"
} elseif (Test-Path -LiteralPath $LocalBrandFile) {
  Remove-Item -Force -LiteralPath $LocalBrandFile
  Write-Output "Removed stale brand override; using default brand: $ActiveCompany"
}

$DesktopDir = [Environment]::GetFolderPath('Desktop')
$DataDir    = Join-Path $DesktopDir $DataDirName
$DbFile     = Join-Path $DataDir $DbFileName
$DbUrl      = 'file:' + ($DbFile -replace '\\', '/')
$IconPath   = Join-Path $PSScriptRoot 'isra-spices.ico'
$LauncherPs = Join-Path $PSScriptRoot 'launch-desktop.ps1'

# 1. Generate clean Isra Spices botanical green .ico icon if missing
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap 64, 64
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)

# Rounded emerald square background (#689D4B)
$bgBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 104, 157, 75))
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$r = 14
$path.AddArc(2, 2, $r*2, $r*2, 180, 90)
$path.AddArc(62 - $r*2, 2, $r*2, $r*2, 270, 90)
$path.AddArc(62 - $r*2, 62 - $r*2, $r*2, $r*2, 0, 90)
$path.AddArc(2, 62 - $r*2, $r*2, $r*2, 90, 90)
$path.CloseFigure()
$g.FillPath($bgBrush, $path)

# White botanical leaf motif inside
$leafBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
$leafPath = New-Object System.Drawing.Drawing2D.GraphicsPath
$leafPath.AddBezier(18, 46, 16, 22, 34, 14, 48, 16)
$leafPath.AddBezier(48, 16, 48, 34, 38, 48, 18, 46)
$g.FillPath($leafBrush, $leafPath)

$stemPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 67, 104, 47)), 3
$stemPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$stemPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$g.DrawLine($stemPen, 16, 48, 41, 23)
$g.Dispose()

# Save as valid PNG-wrapped ICO
$pngStream = New-Object System.IO.MemoryStream
$bmp.Save($pngStream, [System.Drawing.Imaging.ImageFormat]::Png)
$pngBytes = $pngStream.ToArray()
$pngStream.Dispose()
$bmp.Dispose()

$fs = [System.IO.File]::Open($IconPath, [System.IO.FileMode]::Create)
$bw = New-Object System.IO.BinaryWriter($fs)
$bw.Write([UInt16]0)   # Reserved
$bw.Write([UInt16]1)   # Type = ICO
$bw.Write([UInt16]1)   # Count = 1
$bw.Write([Byte]64)    # Width
$bw.Write([Byte]64)    # Height
$bw.Write([Byte]0)     # ColorCount
$bw.Write([Byte]0)     # Reserved
$bw.Write([UInt16]1)   # Planes
$bw.Write([UInt16]32)  # BitCount
$bw.Write([UInt32]$pngBytes.Length)
$bw.Write([UInt32]22)  # ImageOffset (6 + 16)
$bw.Write($pngBytes)
$bw.Close()
$fs.Close()

# 2. Ensure backend/.env & Prisma Client exist (for fresh ZIP installs), then init Desktop SQLite DB
$BackendDir = Join-Path $RepoDir 'backend'
$BackendEnv = Join-Path $BackendDir '.env'
if (!(Test-Path -LiteralPath $BackendEnv)) {
  @(
    'DATABASE_URL="file:./dev.db"'
    'PORT=4000'
    'AUTH_SECRET="isra-spices-idukki-local-auth-secret-2026"'
  ) | Set-Content -LiteralPath $BackendEnv -Encoding UTF8
}

$PrismaSchemaCopy = Join-Path $BackendDir 'node_modules\.prisma\client\schema.prisma'
$CurSchemaHash = if (Test-Path -LiteralPath (Join-Path $BackendDir 'prisma\schema.prisma')) {
  (Get-FileHash (Join-Path $BackendDir 'prisma\schema.prisma') -Algorithm SHA256).Hash
} else { '' }
$ClientSchemaHash = if (Test-Path -LiteralPath $PrismaSchemaCopy) {
  (Get-FileHash $PrismaSchemaCopy -Algorithm SHA256).Hash
} else { '' }
if (!(Test-Path -LiteralPath $PrismaSchemaCopy) -or ($CurSchemaHash -ne $ClientSchemaHash)) {
  Push-Location $BackendDir
  try {
    cmd /c "npx prisma generate"
    if ($LASTEXITCODE -ne 0) {
      throw "prisma generate failed with exit code $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }
}

if (!(Test-Path -LiteralPath $DataDir)) {
  New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
}
$needInitSeed = !(Test-Path -LiteralPath $DbFile) -or ((Get-Item -LiteralPath $DbFile).Length -eq 0)
if (-not $needInitSeed) {
  # Also ensure logins exist if an earlier interrupted run created an empty schema-only DB
  try {
    $prevDbCheck = $env:DATABASE_URL
    $env:DATABASE_URL = $DbUrl
    Push-Location $BackendDir
    $userCountOut = (& npx tsx -e "import { PrismaClient } from '@prisma/client'; const p = new PrismaClient(); p.user.count().then(c => console.log('USER_COUNT:' + c)).finally(() => p.`$disconnect());" 2>$null | Out-String)
    if ($userCountOut -match 'USER_COUNT:0') {
      $needInitSeed = $true
    }
  } catch { } finally {
    Pop-Location
    $env:DATABASE_URL = $prevDbCheck
  }
}

# Always backup existing DB before schema sync, and run non-destructive prisma db push
if ((Test-Path -LiteralPath $DbFile) -and ((Get-Item -LiteralPath $DbFile).Length -gt 0)) {
  $BackupDir = Join-Path $DataDir 'backups'
  if (!(Test-Path -LiteralPath $BackupDir)) {
    New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
  }
  $Stamp = (Get-Date).ToString('yyyyMMdd_HHmmss')
  Copy-Item -LiteralPath $DbFile -Destination (Join-Path $BackupDir "backup_$Stamp.db") -Force -ErrorAction SilentlyContinue
}

$prevDbEnv = $env:DATABASE_URL
$env:DATABASE_URL = $DbUrl
$env:BRAND_NAME = $BrandPayload.companyName
$env:BRAND_TAGLINE = $BrandPayload.tagline
$env:BRAND_SUBTAGLINE = $BrandPayload.subTagline
$env:BRAND_ADDRESS = $BrandPayload.address
$env:BRAND_PHONE = $BrandPayload.phone
$env:BRAND_EMAIL = $BrandPayload.email
$env:BRAND_GSTIN = $BrandPayload.gstin
Push-Location $BackendDir
try {
  cmd /c "npx prisma db push --skip-generate" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "prisma db push failed with exit code $LASTEXITCODE" }
  if ($needInitSeed) {
    cmd /c "npx tsx prisma/seed.ts" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "prisma seed failed with exit code $LASTEXITCODE" }
  }
} finally {
  Pop-Location
  $env:DATABASE_URL = $prevDbEnv
  Remove-Item Env:\BRAND_NAME, Env:\BRAND_TAGLINE, Env:\BRAND_SUBTAGLINE, Env:\BRAND_ADDRESS, Env:\BRAND_PHONE, Env:\BRAND_EMAIL, Env:\BRAND_GSTIN -ErrorAction SilentlyContinue
}

# Save initial launcher state so double-clicking Desktop icon launches immediately
$curHead = ''
if ((Test-Path -LiteralPath (Join-Path $RepoDir '.git')) -and (Get-Command git -ErrorAction SilentlyContinue)) {
  try { $curHead = (& git -C $RepoDir rev-parse HEAD 2>$null | Out-String).Trim() } catch { }
} else {
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $apiCommit = Invoke-RestMethod -Uri 'https://api.github.com/repos/paxod1/billing-spices/commits/main' -TimeoutSec 4 -Headers @{ 'User-Agent' = 'SpiceERP-Setup' }
    if ($apiCommit.sha) { $curHead = [string]$apiCommit.sha }
  } catch { }
}
$curPkgHash = (Get-FileHash (Join-Path $RepoDir 'package.json') -Algorithm SHA256).Hash + ':' +
              (Get-FileHash (Join-Path $RepoDir 'backend\package.json') -Algorithm SHA256).Hash + ':' +
              (Get-FileHash (Join-Path $RepoDir 'frontend\package.json') -Algorithm SHA256).Hash
$curSchemaHash = (Get-FileHash (Join-Path $RepoDir 'backend\prisma\schema.prisma') -Algorithm SHA256).Hash
@{
  commit     = $curHead
  pkgHash    = $curPkgHash
  schemaHash = $curSchemaHash
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $DataDir '.launcher-state.json') -Encoding UTF8

# 3. Create Windows Desktop Shortcut
$shortcutPath = Join-Path $DesktopDir "$ShortcutTitle.lnk"
$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcutPath)
$sc.TargetPath = 'powershell.exe'
$brandArg = if ($CompanyName) { '' } else { " -Brand $Brand" }
$sc.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$LauncherPs`"$brandArg"
$sc.WorkingDirectory = $RepoDir
$sc.IconLocation = "$IconPath,0"
$sc.Description = "Launch $ShortcutTitle Desktop App (with Desktop SQLite DB)"
$sc.Save()

Write-Output "Created Desktop Icon: $shortcutPath"
Write-Output "Created Desktop SQLite Folder: $DataDir"
Write-Output "Desktop SQLite Database File: $DbFile"
