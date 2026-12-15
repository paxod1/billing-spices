$ErrorActionPreference = 'Stop'

$RepoDir    = Split-Path -Parent $PSScriptRoot
$DesktopDir = [Environment]::GetFolderPath('Desktop')
$DataDir    = Join-Path $DesktopDir 'IsraSpices_SQL'
$DbFile     = Join-Path $DataDir 'isra_spices.db'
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

# 2. Initialize separate Desktop SQLite DB folder + database with login accounts
if (!(Test-Path -LiteralPath $DataDir)) {
  New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
}
if (!(Test-Path -LiteralPath $DbFile) -or ((Get-Item -LiteralPath $DbFile).Length -eq 0)) {
  $prevDbEnv = $env:DATABASE_URL
  $env:DATABASE_URL = $DbUrl
  Push-Location (Join-Path $RepoDir 'backend')
  try {
    cmd /c "npx prisma db push --skip-generate" | Out-Null
    cmd /c "npx tsx prisma/seed.ts" | Out-Null
  } finally {
    Pop-Location
    $env:DATABASE_URL = $prevDbEnv
  }
}

# Save initial launcher state so double-clicking Desktop icon launches immediately
$curHead = ''
try { $curHead = (& git -C $RepoDir rev-parse HEAD 2>$null | Out-String).Trim() } catch { }
$curPkgHash = (Get-FileHash (Join-Path $RepoDir 'package.json') -Algorithm SHA256).Hash + ':' +
              (Get-FileHash (Join-Path $RepoDir 'backend\package.json') -Algorithm SHA256).Hash + ':' +
              (Get-FileHash (Join-Path $RepoDir 'frontend\package.json') -Algorithm SHA256).Hash
$curSchemaHash = (Get-FileHash (Join-Path $RepoDir 'backend\prisma\schema.prisma') -Algorithm SHA256).Hash
@{
  commit     = $curHead
  pkgHash    = $curPkgHash
  schemaHash = $curSchemaHash
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $DataDir '.launcher-state.json') -Encoding UTF8

# 3. Create Windows Desktop Shortcut ("Isra Spices ERP.lnk")
$shortcutPath = Join-Path $DesktopDir 'Isra Spices ERP.lnk'
$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcutPath)
$sc.TargetPath = 'powershell.exe'
$sc.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$LauncherPs`""
$sc.WorkingDirectory = $RepoDir
$sc.IconLocation = "$IconPath,0"
$sc.Description = 'Launch Isra Spices ERP Desktop App (with Desktop SQLite DB)'
$sc.Save()

Write-Output "Created Desktop Icon: $shortcutPath"
Write-Output "Created Desktop SQLite Folder: $DataDir"
Write-Output "Desktop SQLite Database File: $DbFile"
