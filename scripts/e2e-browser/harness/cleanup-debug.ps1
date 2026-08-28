# E2E harness helper: kill leftover debug-mode processes only.
# Scope is limited to debug chain markers, debug-only ports,
# or project-scoped dev-server chains, so normal app instances
# outside this project are never affected.

# Kill processes whose command line contains debug markers
# (cross-env args stay visible in parent node/cmd command lines)
Get-CimInstance Win32_Process | Where-Object {
  ($_.Name -in 'node.exe', 'electron.exe') -and
  ($_.CommandLine -match 'YUNA_DEBUG|yuna-debug|output-debug')
} | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}

# Free debug-only ports (9222=CDP / 9229=Inspector);
# any listener there is a leftover debug instance
foreach ($p in 9222, 9229) {
  Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object {
      Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
    }
}

# Kill stale dev-server chains of THIS project only.
# Background: `cmd /c "vite"` -> `pnpm exec vite` -> `node vite.js` leftovers carry
# no debug markers in their command line and do not listen on debug ports, yet they
# hold the fixed dev port 3000, forcing a fresh instance onto another port while the
# Electron main window keeps loading the stale server on 3000. Scope is strictly
# limited to processes whose command line references this project directory AND one
# of the vite chain signatures, so other projects / apps are untouched.
Get-CimInstance Win32_Process | Where-Object {
  $_.CommandLine -and
  ($_.CommandLine -match [regex]::Escape('yuan-platform')) -and
  ($_.CommandLine -match 'vite\.js|pnpm\.js" exec vite|pnpm exec vite|"/c "?vite"? ')
} | ForEach-Object {
  # taskkill /T removes the whole parent-child chain in one shot
  taskkill /pid $_.ProcessId /T /F 2>$null | Out-Null
}

# Free the dev port itself as a final guarantee: any remaining listener on 3000 that
# belongs to this project's vite chain is stale by definition at this point.
Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)" -ErrorAction SilentlyContinue
    if ($proc -and $proc.CommandLine -match 'yuan-platform') {
      Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
    }
  }

Write-Host '[cleanup-debug] done'
