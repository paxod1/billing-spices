param(
  [string]$Brand = '',
  [switch]$NoPull,
  [switch]$ForceRestart,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Continue'

$RepoDir    = Split-Path -Parent $PSScriptRoot
$NodeDir    = Join-Path $RepoDir 'runtime\node'
if (Test-Path -LiteralPath (Join-Path $NodeDir 'node.exe')) {
  $env:PATH = "$NodeDir;$env:PATH"
}
$BrandsFile = Join-Path $PSScriptRoot 'brands.json'
$LocalBrandFile = Join-Path $RepoDir 'brand.local.json'

if ($Brand) {
  $allBrands = Get-Content -LiteralPath $BrandsFile -Raw | ConvertFrom-Json
  $ActiveBrand = $allBrands.$Brand
  if (-not $ActiveBrand) {
    $ActiveBrand = $allBrands.isra
  }
} elseif (Test-Path -LiteralPath $LocalBrandFile) {
  $ActiveBrand = Get-Content -LiteralPath $LocalBrandFile -Raw | ConvertFrom-Json
} else {
  $ActiveBrand = (Get-Content -LiteralPath $BrandsFile -Raw | ConvertFrom-Json).isra
}

$BrandName   = [string]$ActiveBrand.companyName
$BrandTag    = [string]$ActiveBrand.tagline
$BrandSub    = [string]$ActiveBrand.subTagline
$BrandAddr   = [string]$ActiveBrand.address
$BrandEmail  = [string]$ActiveBrand.email
$AppTitle    = [string]$ActiveBrand.shortcutName
$DataDirName = [string]$ActiveBrand.dataDirName
$DbFileName  = [string]$ActiveBrand.dbFileName
$CookieName  = if ($ActiveBrand.cookieName) { [string]$ActiveBrand.cookieName } else { 'isra_session' }

$DesktopDir = [Environment]::GetFolderPath('Desktop')
$DataDir    = Join-Path $DesktopDir $DataDirName
$DbFile     = Join-Path $DataDir $DbFileName
$DbUrl      = 'file:' + ($DbFile -replace '\\', '/')
$StateFile  = Join-Path $DataDir '.launcher-state.json'
$LaunchLog  = Join-Path $DataDir 'launcher.log'
$ApiLog     = Join-Path $DataDir 'api.log'
$ApiErrLog  = Join-Path $DataDir 'api.err.log'
$WebLog     = Join-Path $DataDir 'web.log'
$WebErrLog  = Join-Path $DataDir 'web.err.log'
$ApiPidFile = Join-Path $DataDir '.api.pid'
$WebPidFile = Join-Path $DataDir '.web.pid'

$ApiPort      = if ($ActiveBrand.apiPort) { [int]$ActiveBrand.apiPort } else { 4500 }
$WebPort      = if ($ActiveBrand.webPort) { [int]$ActiveBrand.webPort } else { 3500 }
$AppUrl       = "http://localhost:$WebPort"
$ApiUrl       = "http://localhost:$ApiPort"
$WebProbeUrl  = "http://127.0.0.1:$WebPort"
$ApiProbeUrl  = "http://127.0.0.1:$ApiPort"

if (!(Test-Path -LiteralPath $DataDir)) {
  New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
}

function Write-LaunchLog([string]$Msg) {
  $ts = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
  Add-Content -LiteralPath $LaunchLog -Value "[$ts] $Msg"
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

function Show-ErrorPopup([string]$Msg) {
  if ($NoBrowser) { return }
  try {
    Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
    [System.Windows.Forms.MessageBox]::Show($Msg, $AppTitle, 'OK', 'Error') | Out-Null
  } catch { }
}

function Stop-DesktopService([int]$Port, [string]$PidFile = '') {
  $pids = New-Object System.Collections.Generic.HashSet[int]
  if ($PidFile -and (Test-Path -LiteralPath $PidFile)) {
    try {
      $savedPid = [int](Get-Content -LiteralPath $PidFile -Raw).Trim()
      if ($savedPid -gt 0) { [void]$pids.Add($savedPid) }
    } catch { }
    Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
  }
  $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if ($conns) {
    $conns | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
      if ($_ -gt 0) { [void]$pids.Add([int]$_) }
    }
  }
  foreach ($procId in $pids) {
    try {
      & taskkill.exe /PID $procId /T /F 2>$null | Out-Null
      Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    } catch { }
  }
  $waitDeadline = (Get-Date).AddSeconds(4)
  while ((Get-Date) -lt $waitDeadline) {
    if (-not (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 200
  }
}

function Stop-PortListener([int]$Port) {
  Stop-DesktopService -Port $Port
}

function Get-NodeExecutable {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd) { return $cmd.Source }
  throw 'Node.js runtime not found in PATH or runtime\node.'
}

function Set-ScopedEnv([hashtable]$Vars) {
  $saved = @{}
  foreach ($k in $Vars.Keys) {
    $saved[$k] = [Environment]::GetEnvironmentVariable($k, 'Process')
    [Environment]::SetEnvironmentVariable($k, [string]$Vars[$k], 'Process')
  }
  return $saved
}

function Restore-ScopedEnv([hashtable]$Saved) {
  foreach ($k in $Saved.Keys) {
    [Environment]::SetEnvironmentVariable($k, $Saved[$k], 'Process')
  }
}

function Test-HttpOk([string]$Url) {
  try {
    $res = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
    return ($res.StatusCode -eq 200)
  } catch {
    return $false
  }
}

function Test-WebFullyReady([string]$BaseUrl) {
  try {
    $page = Invoke-WebRequest -Uri $BaseUrl -UseBasicParsing -TimeoutSec 5
    if ($page.StatusCode -ne 200) { return $false }
    $health = Invoke-WebRequest -Uri "$BaseUrl/api/health" -UseBasicParsing -TimeoutSec 4
    if ($health.StatusCode -ne 200) { return $false }
    $assetMatch = [regex]::Match($page.Content, '/_next/static/(?:css|chunks)/[^"''\s>\\]+')
    if ($assetMatch.Success) {
      $asset = Invoke-WebRequest -Uri ($BaseUrl + $assetMatch.Value) -UseBasicParsing -TimeoutSec 4
      if ($asset.StatusCode -ne 200) { return $false }
    }
    return $true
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

function Get-SourceStamp([string]$RootDir) {
  $latestTicks = 0L
  $fileCount = 0
  foreach ($sub in @('frontend\src', 'backend\src')) {
    $dir = Join-Path $RootDir $sub
    if (Test-Path -LiteralPath $dir) {
      Get-ChildItem -LiteralPath $dir -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object {
        $fileCount++
        if ($_.LastWriteTimeUtc.Ticks -gt $latestTicks) {
          $latestTicks = $_.LastWriteTimeUtc.Ticks
        }
      }
    }
  }
  return "${fileCount}:${latestTicks}"
}

try {
  Write-LaunchLog 'Desktop shortcut clicked.'

  $state = @{ commit = ''; pkgHash = ''; schemaHash = ''; srcStamp = '' }
  if (Test-Path -LiteralPath $StateFile) {
    try {
      $loaded = Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json
      if ($loaded.commit) { $state.commit = [string]$loaded.commit }
      if ($loaded.pkgHash) { $state.pkgHash = [string]$loaded.pkgHash }
      if ($loaded.schemaHash) { $state.schemaHash = [string]$loaded.schemaHash }
      if ($loaded.srcStamp) { $state.srcStamp = [string]$loaded.srcStamp }
    } catch { }
  }

  # 1. Auto-pull latest repo changes (via Git if cloned, OR GitHub ZIP if installed from ZIP)
  #    Never touches Desktop\*\*.db, brand.local.json, or runtime!
  $codeUpdated = $false
  $currentHead = ''

  if (-not $NoPull -and (Test-Path -LiteralPath (Join-Path $RepoDir '.git')) -and (Get-Command git -ErrorAction SilentlyContinue)) {
    try {
      $env:GIT_TERMINAL_PROMPT = '0'
      $dirty = & git -C $RepoDir status --porcelain 2>$null
      if ([string]::IsNullOrWhiteSpace(($dirty -join ''))) {
        $beforeHead = (& git -C $RepoDir rev-parse HEAD 2>$null | Out-String).Trim()
        & git -C $RepoDir pull --ff-only origin main 2>$null | Out-Null
        $afterHead = (& git -C $RepoDir rev-parse HEAD 2>$null | Out-String).Trim()
        if ($beforeHead -and $afterHead -and ($beforeHead -ne $afterHead)) {
          $codeUpdated = $true
          Write-LaunchLog "Pulled git updates: $beforeHead -> $afterHead"
        }
      }
      $currentHead = (& git -C $RepoDir rev-parse HEAD 2>$null | Out-String).Trim()
    } catch {
      Write-LaunchLog "Git sync skipped: $($_.Exception.Message)"
    }
  } elseif (-not $NoPull) {
    try {
      [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
      $apiCommit = Invoke-RestMethod -Uri 'https://api.github.com/repos/paxod1/billing-spices/commits/main' -TimeoutSec 4 -Headers @{ 'User-Agent' = 'SpiceERP-Updater' }
      $remoteSha = [string]$apiCommit.sha
      if ($remoteSha -and $state.commit -and ($remoteSha -ne $state.commit)) {
        Write-LaunchLog "New GitHub update found ($($state.commit) -> $remoteSha). Downloading safely..."
        Show-ToastBalloon $AppTitle 'Updating software cleanly (data preserved)...'
        Stop-PortListener -Port $ApiPort
        Stop-PortListener -Port $WebPort

        $tempZip = Join-Path $env:TEMP 'spice-erp-update.zip'
        $tempEx  = Join-Path $env:TEMP ('spice-ex-' + [Guid]::NewGuid().ToString('N'))
        try {
          Invoke-WebRequest -Uri 'https://github.com/paxod1/billing-spices/archive/refs/heads/main.zip' -OutFile $tempZip -UseBasicParsing -TimeoutSec 30
          Expand-Archive -Path $tempZip -DestinationPath $tempEx -Force
          $srcDir = (Get-ChildItem -LiteralPath $tempEx -Directory | Select-Object -First 1).FullName
          & robocopy $srcDir $RepoDir /E /XD node_modules .next .next-desktop .git runtime dist-zip /XF *.db *.db-journal *.db.bak .env brand.local.json *.tsbuildinfo *.log | Out-Null
          if ($LASTEXITCODE -le 7) {
            $codeUpdated = $true
            $currentHead = $remoteSha
            Write-LaunchLog "Updated files to commit $remoteSha successfully."
          }
        } finally {
          Remove-Item -Force -LiteralPath $tempZip -ErrorAction SilentlyContinue
          Remove-Item -Recurse -Force -LiteralPath $tempEx -ErrorAction SilentlyContinue
        }
      } elseif ($remoteSha) {
        $currentHead = $remoteSha
      }
    } catch {
      Write-LaunchLog "Online update check skipped: $($_.Exception.Message)"
    }
  }

  if (-not $currentHead -and $state.commit) {
    $currentHead = $state.commit
  }
  if ($state.commit -and $currentHead -and ($state.commit -ne $currentHead)) {
    $codeUpdated = $true
  }

  # 2. Install dependencies only if missing or package.json changed
  $curPkgHash = (Get-FileHashSafe (Join-Path $RepoDir 'package.json')) + ':' +
                (Get-FileHashSafe (Join-Path $RepoDir 'backend\package.json')) + ':' +
                (Get-FileHashSafe (Join-Path $RepoDir 'frontend\package.json'))
  $curSchemaHash = Get-FileHashSafe (Join-Path $RepoDir 'backend\prisma\schema.prisma')

  $needInstall = (-not (Test-Path -LiteralPath (Join-Path $RepoDir 'backend\node_modules'))) -or
                 (-not (Test-Path -LiteralPath (Join-Path $RepoDir 'frontend\node_modules'))) -or
                 ($state.pkgHash -and $state.pkgHash -ne $curPkgHash)

  if ($needInstall) {
    Write-LaunchLog 'Installing npm dependencies...'
    Show-ToastBalloon $AppTitle 'Installing dependencies...'
    Push-Location $RepoDir
    cmd /c npm run install:all >> $LaunchLog 2>&1
    Pop-Location
  }

  # 3. Ensure Desktop SQLite DB exists & matches schema (never touch other databases)
  $dbIsNew = (-not (Test-Path -LiteralPath $DbFile)) -or ((Get-Item -LiteralPath $DbFile).Length -eq 0)
  $curClientSchemaHash = Get-FileHashSafe (Join-Path $RepoDir 'backend\node_modules\.prisma\client\schema.prisma')
  $needPrismaGen = (-not $curClientSchemaHash) -or ($curClientSchemaHash -ne $curSchemaHash)
  $needDbSync = $dbIsNew -or ($state.schemaHash -ne $curSchemaHash) -or $needPrismaGen

  if ($needDbSync) {
    Write-LaunchLog "Syncing Desktop SQLite DB at $DbFile (isNew=$dbIsNew, gen=$needPrismaGen)..."
    if (-not $dbIsNew) {
      $backupDir = Join-Path $DataDir 'backups'
      if (!(Test-Path -LiteralPath $backupDir)) { New-Item -ItemType Directory -Path $backupDir -Force | Out-Null }
      $stamp = (Get-Date).ToString('yyyyMMdd_HHmmss')
      Copy-Item -LiteralPath $DbFile -Destination (Join-Path $backupDir "backup_$stamp.db") -Force -ErrorAction SilentlyContinue
    }
    if ($needPrismaGen) {
      Stop-DesktopService -Port $ApiPort -PidFile $ApiPidFile
      $codeUpdated = $true
    }
    $prevDbEnv = $env:DATABASE_URL
    $env:DATABASE_URL = $DbUrl
    $env:BRAND_NAME = $BrandName
    $env:BRAND_TAGLINE = $BrandTag
    $env:BRAND_SUBTAGLINE = $BrandSub
    $env:BRAND_ADDRESS = $BrandAddr
    $env:BRAND_EMAIL = $BrandEmail
    Push-Location (Join-Path $RepoDir 'backend')
    if ($needPrismaGen) {
      cmd /c "npx prisma generate" >> $LaunchLog 2>&1
    }
    cmd /c "npx prisma db push --skip-generate" >> $LaunchLog 2>&1
    if ($dbIsNew) {
      cmd /c "npx tsx prisma/seed.ts" >> $LaunchLog 2>&1
    }
    Pop-Location
    $env:DATABASE_URL = $prevDbEnv
    Remove-Item Env:\BRAND_NAME, Env:\BRAND_TAGLINE, Env:\BRAND_SUBTAGLINE, Env:\BRAND_ADDRESS, Env:\BRAND_EMAIL -ErrorAction SilentlyContinue
  }

  $curSrcStamp = Get-SourceStamp $RepoDir
  if ($state.srcStamp -and ($state.srcStamp -ne $curSrcStamp)) {
    $codeUpdated = $true
    Write-LaunchLog "Detected local source changes ($($state.srcStamp) -> $curSrcStamp)."
  }

  @{
    commit     = $currentHead
    pkgHash    = $curPkgHash
    schemaHash = $curSchemaHash
    srcStamp   = $curSrcStamp
  } | ConvertTo-Json | Set-Content -LiteralPath $StateFile -Encoding UTF8

  # 4. Serialize concurrent shortcut clicks per brand so rapid double-clicks never double-spawn servers
  $mutex = New-Object System.Threading.Mutex($false, "SpiceERP_Launch_${WebPort}_${ApiPort}")
  $lockHeld = $false
  try {
    try {
      $lockHeld = $mutex.WaitOne(60000)
    } catch [System.Threading.AbandonedMutexException] {
      $lockHeld = $true
    }

    if ($codeUpdated -or $ForceRestart) {
      Write-LaunchLog 'Restarting Desktop servers for updated code...'
      Stop-DesktopService -Port $ApiPort -PidFile $ApiPidFile
      Stop-DesktopService -Port $WebPort -PidFile $WebPidFile
      $desktopCacheDir = Join-Path (Join-Path $RepoDir 'frontend') '.next-desktop'
      if (Test-Path -LiteralPath $desktopCacheDir) {
        Remove-Item -LiteralPath $desktopCacheDir -Recurse -Force -ErrorAction SilentlyContinue
      }
    }

    $nodeExe  = Get-NodeExecutable
    $apiReady = Test-HttpOk "$ApiProbeUrl/api/health"
    $webReady = $apiReady -and (Test-WebFullyReady $WebProbeUrl)

    if (-not $apiReady -or -not $webReady) {
      if (-not $NoBrowser) { Show-ToastBalloon $AppTitle "Starting $AppTitle..." }
    }

    if (-not $apiReady) {
      Stop-DesktopService -Port $ApiPort -PidFile $ApiPidFile
      Write-LaunchLog "Starting API on port $ApiPort for $BrandName ($DbFile)..."
      $savedApiEnv = Set-ScopedEnv @{
        DATABASE_URL        = $DbUrl
        PORT                = "$ApiPort"
        SESSION_COOKIE_NAME = $CookieName
        BRAND_NAME          = $BrandName
        BRAND_TAGLINE       = $BrandTag
        BRAND_SUBTAGLINE    = $BrandSub
        BRAND_ADDRESS       = $BrandAddr
        BRAND_EMAIL         = $BrandEmail
        AUTH_SECRET         = 'isra-spices-idukki-local-auth-secret-2026'
      }
      try {
        $apiProc = Start-Process -FilePath $nodeExe `
          -ArgumentList @('node_modules\tsx\dist\cli.mjs', 'src/server.ts') `
          -WorkingDirectory (Join-Path $RepoDir 'backend') `
          -RedirectStandardOutput $ApiLog `
          -RedirectStandardError $ApiErrLog `
          -WindowStyle Hidden `
          -PassThru
        if ($apiProc) { Set-Content -LiteralPath $ApiPidFile -Value $apiProc.Id -Encoding ASCII }
      } finally {
        Restore-ScopedEnv $savedApiEnv
      }

      $apiDeadline = (Get-Date).AddSeconds(30)
      while ((Get-Date) -lt $apiDeadline) {
        if (Test-HttpOk "$ApiProbeUrl/api/health") {
          $apiReady = $true
          break
        }
        Start-Sleep -Milliseconds 400
      }
      if (-not $apiReady) {
        Write-LaunchLog "Timed out waiting for API readiness on port $ApiPort."
        Show-ErrorPopup "$AppTitle API could not start within 30 seconds.`nCheck log at:`n$ApiLog`n$ApiErrLog"
        exit 1
      }
    }

    $webHealthy = Test-WebFullyReady $WebProbeUrl
    if (-not $webHealthy) {
      Stop-DesktopService -Port $WebPort -PidFile $WebPidFile
      Write-LaunchLog "Starting Frontend on port $WebPort ($BrandName)..."
      $savedWebEnv = Set-ScopedEnv @{
        API_URL                   = $ApiProbeUrl
        NEXT_DIST_DIR             = '.next-desktop'
        NEXT_PUBLIC_BRAND_NAME    = $BrandName
        NEXT_PUBLIC_BRAND_TAGLINE = $BrandTag
        NEXT_PUBLIC_BRAND_SUBTAGLINE = $BrandSub
        NEXT_PUBLIC_BRAND_ADDRESS = $BrandAddr
      }
      try {
        $webProc = Start-Process -FilePath $nodeExe `
          -ArgumentList @('node_modules\next\dist\bin\next', 'dev', '-p', "$WebPort") `
          -WorkingDirectory (Join-Path $RepoDir 'frontend') `
          -RedirectStandardOutput $WebLog `
          -RedirectStandardError $WebErrLog `
          -WindowStyle Hidden `
          -PassThru
        if ($webProc) { Set-Content -LiteralPath $WebPidFile -Value $webProc.Id -Encoding ASCII }
      } finally {
        Restore-ScopedEnv $savedWebEnv
      }
    }

    # Wait for API, Next.js page, static assets, AND Next->API proxy to return HTTP 200 before opening window
    $ready = $false
    $deadline = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $deadline) {
      $a = Test-HttpOk "$ApiProbeUrl/api/health"
      $w = Test-WebFullyReady $WebProbeUrl
      if ($a -and $w) {
        $ready = $true
        break
      }
      Start-Sleep -Milliseconds 600
    }

    if (-not $ready) {
      Write-LaunchLog 'Timed out waiting for API/Web readiness.'
      Show-ErrorPopup "$AppTitle could not start within 90 seconds.`nCheck logs at:`n$WebLog`n$WebErrLog"
      exit 1
    }
  } finally {
    if ($lockHeld) {
      try { $mutex.ReleaseMutex() } catch { }
    }
    try { $mutex.Dispose() } catch { }
  }

  Write-LaunchLog "Servers ready at $AppUrl (API: $ApiProbeUrl). Launching window..."

  if (-not $NoBrowser) {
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
  }
} catch {
  Write-LaunchLog "FATAL: $($_.Exception.Message)"
  Show-ErrorPopup "Failed to launch ${AppTitle}:`n$($_.Exception.Message)"
  exit 1
}
