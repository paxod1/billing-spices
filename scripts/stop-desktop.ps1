$ErrorActionPreference = 'SilentlyContinue'

foreach ($port in @(4500, 3500, 4600, 3600, 4700, 3700)) {
  $conns = Get-NetTCPConnection -LocalPort $port -State Listen
  if ($conns) {
    $conns | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
      Stop-Process -Id $_ -Force
      Write-Output "Stopped Desktop ERP process PID $_ (port $port)"
    }
  }
}
