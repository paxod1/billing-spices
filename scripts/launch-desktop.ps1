param(
  [switch]$NoPull,
  [switch]$ForceRestart
)

$ErrorActionPreference = 'Stop'

$RepoDir    = Split-Path -Parent $PSScriptRoot
$DesktopDir = [Environment]::GetFolderPath('Desktop')
$DataDir    = Join-Path $DesktopDir 'IsraSpices_SQL'
$DbFile     = Join-Path $DataDir 'isra_spices.db'
$DbUrl      = 'file:' + ($DbFile -replace '\\', '/')
$StateFile  = Join-Path $DataDir '.launcher-state.json'
$ApiLog     = Join-Path $DataDir 'api.log'
$WebLog     = Join-Path $DataDir 'web.log'

$ApiPort = 4500
$WebPort = 3500
$AppUrl  = "http://localhost:$WebPort"
$ApiUrl  = "http://localhost:$ApiPort"

if (!(Test-Path -LiteralPath $DataDir)) {
  New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
}

function Show-ToastBalloon([string]$Title, [string]$Text) {
  try {
    Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
    Add-Type -AssemblyName System.Drawing -ErrorAction SilentlyContinue
    $notify = New-Object System.Windows.Forms.NotifyIcon
    $icoPath = Join-Path $PSScriptRoot 'isra-spices.ico'
    if (Test-Path -LiteralPath $icoPath) {
      $notify.Icon = New-Object System.Drawing.Icon($icoPath)
    } else {
      $notify.Icon = [System.Drawing.SystemIcons]::Application
    }
    $notify.Visible = $true
    $notify.ShowBalloonTip(3500, $Title, $Text, [System.Windows.Forms.ToolTipIcon]::Info)
    Start-Sleep -Milliseconds 300
    $notify.Dispose()
  } catch { }
}

function Stop-PortListener([int]$Port) {
  $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if ($conns) {
    $conns | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
      try { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } catch { }
    }
    Start-Sleep -Milliseconds 400
  }
}

function Test-HttpOk([string]$Url) {
  try {
    $res = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
    return ($res.StatusCode -ge 200 -and $res.StatusCode -lt 500)
  } catch {
    return $false
  }
}

function Get-FileHashSafe([string]$Path) {
  if (Test-Path -LiteralPath $Path) {
    return (Get-FileHash -Path $Path -Algorithm SHA256).Hash
  }
  return ''
}

$state = @{ commit = ''; pkgHash = ''; schemaHash = '' }
if (Test-Path -LiteralPath $StateFile) {
  try {
    $loaded = Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json
    if ($loaded.commit) { $state.commit = $loaded.commit }
    if ($loaded.pkgHash) { $state.pkgHash = $loaded.pkgHash }
    if ($loaded.schemaHash) { $state.schemaHash = $loaded.schemaHash }
  } catch { }
}

# 1. Auto-pull latest repo changes when clean & online (never touches Desktop\IsraSpices_SQL)
$codeUpdated = $false
if (-not $NoPull -and (Test-Path -LiteralPath (Join-Path $RepoDir '.git'))) {
  try {
    $dirty = git -C $RepoDir status --porcelain 2>$null
    if ([string]::IsNullOrWhiteSpace(($dirty -join ''))) {
      $beforeHead = (git -C $RepoDir rev-parse HEAD 2>$null).Trim()
      git -C $RepoDir pull --ff-only origin main 2>$null | Out-Null
      $afterHead = (git -C $RepoDir rev-parse HEAD 2>$null).Trim()
      if ($beforeHead -and $afterHead -and ($beforeHead -ne $afterHead)) {
        $codeUpdated = $true
      }
    }
  } catch { }
}

$currentHead = ''
try { $currentHead = (git -C $RepoDir rev-parse HEAD 2>$null).Trim() } catch { }
if ($state.commit -and $currentHead -and ($state.commit -ne $currentHead)) {
  $codeUpdated = $true
}

# 2. Check package.json & schema.prisma changes
$curPkgHash = (Get-FileHashSafe (Join-Path $RepoDir 'package.json')) + ':' +
              (Get-FileHashSafe (Join-Path $RepoDir 'backend\package.json')) + ':' +
              (Get-FileHashSafe (Join-Path $RepoDir 'frontend\package.json'))
$curSchemaHash = Get-FileHashSafe (Join-Path $RepoDir 'backend\prisma\schema.prisma')

$needInstall = (-not (Test-Path -LiteralPath (Join-Path $RepoDir 'backend\node_modules'))) -or
               (-not (Test-Path -LiteralPath (Join-Path $RepoDir 'frontend\node_modules'))) -or
               ($state.pkgHash -and $state.pkgHash -ne $curPkgHash)

$dbIsNew = -not (Test-Path -LiteralPath $DbFile)
$needDbSync = $dbIsNew -or ($state.schemaHash -ne $curSchemaHash)

if ($needInstall) {
  Show-ToastBalloon 'Isra Spices ERP' 'Installing updated dependencies...'
  Push-Location $RepoDir
  try {
    cmd /c npm run install:all >> $ApiLog 2>&1
  } finally {
    Pop-Location
  }
}

if ($needDbSync) {
  Show-ToastBalloon 'Isra Spices ERP' 'Initializing Isra Spices Desktop SQLite database...'
  $prevDbEnv = $env:DATABASE_URL
  $env:DATABASE_URL = $DbUrl
  Push-Location (Join-Path $RepoDir 'backend')
  try {
    cmd /c npx prisma db push --skip-generate >> $ApiLog 2>&1
    cmd /c npx prisma generate >> $ApiLog 2>&1
    if ($dbIsNew) {
      cmd /c npx tsx prisma/seed.ts >> $ApiLog 2>&1
    }
  } finally {
    Pop-Location
    $env:DATABASE_URL = $prevDbEnv
  }
}

@{
  commit     = $currentHead
  pkgHash    = $curPkgHash
  schemaHash = $curSchemaHash
} | ConvertTo-Json | Set-Content -LiteralPath $StateFile -Encoding UTF8

# 3. Restart desktop servers if code updated or ForceRestart requested
if ($codeUpdated -or $ForceRestart) {
  Stop-PortListener -Port $ApiPort
  Stop-PortListener -Port $WebPort
}

$apiReady = Test-HttpOk "$ApiUrl/api/health"
$webReady = Test-HttpOk $AppUrl

if (-not $apiReady -or -not $webReady) {
  Show-ToastBalloon 'Isra Spices ERP' 'Starting local billing server & opening app...'
}

if (-not $apiReady) {
  $apiCmd = "set `"DATABASE_URL=$DbUrl`" && set `"PORT=$ApiPort`" && set `"AUTH_SECRET=isra-spices-idukki-local-auth-secret-2026`" && npx tsx watch src/server.ts > `"$ApiLog`" 2>&1"
  Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $apiCmd -WorkingDirectory (Join-Path $RepoDir 'backend') -WindowStyle Hidden | Out-Null
}

if (-not $webReady) {
  $webCmd = "set `"API_URL=$ApiUrl`" && set `"NEXT_DIST_DIR=.next-desktop`" && npx next dev -p $WebPort > `"$WebLog`" 2>&1"
  Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $webCmd -WorkingDirectory (Join-Path $RepoDir 'frontend') -WindowStyle Hidden | Out-Null
}

# Wait for both API & Web to respond cleanly (up to 45s)
$deadline = (Get-Date).AddSeconds(45)
while ((Get-Date) -lt $deadline) {
  if ((Test-HttpOk "$ApiUrl/api/health") -and (Test-HttpOk $AppUrl)) {
    break
  }
  Start-Sleep -Milliseconds 600
}

# 4. Open as standalone Desktop App Window via Edge or Chrome (fallback to default browser)
$edgePaths = @(
  "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$chromePaths = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles(x86)\Google\Chrome\Application\chrome.exe",
  "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
)

$browserExe = ($edgePaths + $chromePaths | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1)
if ($browserExe) {
  Start-Process -FilePath $browserExe -ArgumentList "--app=$AppUrl", "--window-size=1360,860" | Out-Null
} else {
  Start-Process $AppUrl | Out-Null
}
