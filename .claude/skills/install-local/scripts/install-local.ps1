<#
.SYNOPSIS
  Build Biu from this repo and overwrite the locally installed Windows copy.

.DESCRIPTION
  1. Pick the Node version from package.json "engines.node" (via nvm-windows dir, PATH only for this process).
  2. pnpm install (purges a broken node_modules without prompting).
  3. pnpm build (rsbuild + electron-builder -> dist\artifacts\win-unpacked).
  4. Locate the installed Biu from the registry uninstall key.
  5. Stop running Biu, robocopy win-unpacked over the install dir, verify app.asar hash, relaunch.

.PARAMETER SkipBuild
  Reuse the existing dist\artifacts\win-unpacked (no install/build).

.PARAMETER NoLaunch
  Do not relaunch Biu after copying.

.PARAMETER DryRun
  Resolve Node, artifact and install dir, print the plan, change nothing.
#>
param(
  [switch]$SkipBuild,
  [switch]$NoLaunch,
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"

function Write-Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }
function Stop-WithError($msg) { Write-Host "ERROR: $msg" -ForegroundColor Red; exit 1 }

# Repo root = three levels above this script (.claude\skills\install-local\scripts)
$repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..\..")).Path
Set-Location $repo
if (-not (Test-Path "$repo\package.json")) { Stop-WithError "package.json not found in $repo" }
$pkg = Get-Content "$repo\package.json" -Raw | ConvertFrom-Json
if ($pkg.productName -ne "Biu") { Stop-WithError "Not the Biu repo (productName=$($pkg.productName))" }

# --- 1. Node version -------------------------------------------------------
$wantNode = $pkg.engines.node
$haveNode = $null
if (Get-Command node -ErrorAction SilentlyContinue) { $haveNode = (node -v).TrimStart("v") }
if ($wantNode -and $haveNode -ne $wantNode) {
  $roots = @()
  if (Get-Command nvm -ErrorAction SilentlyContinue) {
    $line = (nvm root | Out-String)
    if ($line -match "Current Root:\s*(.+)") { $roots += $Matches[1].Trim() }
  }
  if ($env:NVM_HOME) { $roots += $env:NVM_HOME }
  $nodeDir = $roots | ForEach-Object { Join-Path $_ "v$wantNode" } | Where-Object { Test-Path (Join-Path $_ "node.exe") } | Select-Object -First 1
  if (-not $nodeDir) { Stop-WithError "Need Node $wantNode (have $haveNode). Install it: nvm install $wantNode" }
  $env:Path = "$nodeDir;$env:Path"
  Write-Step "Using Node $wantNode from $nodeDir (this process only)"
} else {
  Write-Step "Using Node $haveNode"
}

# --- Artifact dir ----------------------------------------------------------
$unpacked = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "win-arm64-unpacked" } else { "win-unpacked" }
$artifact = Join-Path $repo "dist\artifacts\$unpacked"

# --- 4. Install dir --------------------------------------------------------
$keys = @(
  "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
  "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
  "HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*"
)
$entry = Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq "Biu" -or $_.DisplayName -like "Biu *" } | Select-Object -First 1
$installDir = $null
if ($entry) {
  if ($entry.InstallLocation) { $installDir = $entry.InstallLocation }
  elseif ($entry.DisplayIcon) { $installDir = Split-Path (($entry.DisplayIcon -split ",")[0].Trim('"')) }
  elseif ($entry.UninstallString -match '"([^"]+)"') { $installDir = Split-Path $Matches[1] }
}
if (-not $installDir -and (Test-Path "$env:LOCALAPPDATA\Programs\Biu\Biu.exe")) { $installDir = "$env:LOCALAPPDATA\Programs\Biu" }
if (-not $installDir -or -not (Test-Path (Join-Path $installDir "Biu.exe"))) {
  Stop-WithError "Installed Biu not found. Install once with dist\artifacts\Biu-*-win-setup-*.exe, then rerun."
}
Write-Step "Installed Biu: $installDir (version $($entry.DisplayVersion))"
Write-Step "Artifact: $artifact"

if ($DryRun) {
  $running = @(Get-Process Biu -ErrorAction SilentlyContinue).Count
  Write-Step "DryRun: would $(if ($SkipBuild) {'skip build'} else {'pnpm install + pnpm build'}), stop $running Biu process(es), robocopy, $(if ($NoLaunch) {'not relaunch'} else {'relaunch'})"
  if (Test-Path "$artifact\resources\app.asar") { Write-Step "Existing artifact built: $((Get-Item "$artifact\resources\app.asar").LastWriteTime)" }
  exit 0
}

# --- 2 + 3. Install deps and build ----------------------------------------
if (-not $SkipBuild) {
  $buildStart = Get-Date
  Write-Step "pnpm install"
  pnpm install --config.confirmModulesPurge=false
  if ($LASTEXITCODE -ne 0) { Stop-WithError "pnpm install failed ($LASTEXITCODE)" }

  Write-Step "pnpm build (all win targets, takes a few minutes)"
  pnpm build
  if ($LASTEXITCODE -ne 0) { Stop-WithError "pnpm build failed ($LASTEXITCODE)" }

  # electron-builder errors are caught and only logged by plugins/electron-build.ts, so check freshness.
  $asar = Join-Path $artifact "resources\app.asar"
  if (-not (Test-Path $asar) -or (Get-Item $asar).LastWriteTime -lt $buildStart) {
    Stop-WithError "Build did not produce a fresh $asar - check electron-builder output above"
  }
}
if (-not (Test-Path "$artifact\Biu.exe")) { Stop-WithError "$artifact\Biu.exe missing - run without -SkipBuild" }

# --- 5. Stop, copy, verify, relaunch --------------------------------------
$procs = @(Get-Process Biu -ErrorAction SilentlyContinue)
if ($procs.Count) {
  Write-Step "Stopping $($procs.Count) Biu process(es)"
  $procs | Stop-Process -Force -Confirm:$false
  for ($i = 0; $i -lt 20 -and @(Get-Process Biu -ErrorAction SilentlyContinue).Count; $i++) { Start-Sleep -Milliseconds 500 }
  if (@(Get-Process Biu -ErrorAction SilentlyContinue).Count) { Stop-WithError "Biu still running, close it manually and rerun with -SkipBuild" }
}

Write-Step "Copying $artifact -> $installDir"
robocopy $artifact $installDir /E /R:3 /W:1 /NFL /NDL /NP /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { Stop-WithError "robocopy failed ($LASTEXITCODE)" }

$src = (Get-FileHash "$artifact\resources\app.asar").Hash
$dst = (Get-FileHash "$installDir\resources\app.asar").Hash
if ($src -ne $dst) { Stop-WithError "app.asar hash mismatch after copy" }
Write-Step "Verified app.asar ($($src.Substring(0, 12)))"

if (-not $NoLaunch) {
  Start-Process (Join-Path $installDir "Biu.exe")
  Write-Step "Relaunched Biu"
}
Write-Host "Done." -ForegroundColor Green
