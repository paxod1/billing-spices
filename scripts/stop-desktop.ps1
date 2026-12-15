$ErrorActionPreference = 'SilentlyContinue'

foreach ($port in @(4500, 3500)) {
  $conns = Get-NetTCPConnection -LocalPort $port -State Listen
  if ($conns) {
    $conns | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
      Stop-Process -Id $_ -Force
      Write-Output "Stopped Isra Spices Desktop process PID $_ (port $port)"
    }
  }
}
