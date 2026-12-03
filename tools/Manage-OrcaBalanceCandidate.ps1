param(
  [Parameter(Mandatory = $true)][string]$Resources,
  [ValidateSet('Verify', 'Apply', 'Rollback')][string]$Mode = 'Verify'
)
$ErrorActionPreference = 'Stop'
$resourceRoot = (Resolve-Path -LiteralPath $Resources).ProviderPath
$orcaExe = Join-Path (Split-Path -Parent $resourceRoot) 'Orca.exe'
$manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'files.json') -Raw | ConvertFrom-Json
$payload = Join-Path $PSScriptRoot 'payload'
if ($manifest.build -cnotmatch '^1\.4\.287-balance\.win\.([12])$') { throw 'Unknown candidate build.' }
$backup = Join-Path $resourceRoot "orca-balance-1.4.287-win$($Matches[1])-backup"

function Get-Hash([string]$Path) {
  if (Test-Path -LiteralPath $Path -PathType Leaf) {
    return (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant()
  }
  return $null
}

function Copy-Atomic([string]$From, [string]$To) {
  [IO.Directory]::CreateDirectory((Split-Path -Parent $To)) | Out-Null
  $temp = "$To.$([guid]::NewGuid().ToString('N')).stage"
  $replaced = "$temp.previous"
  try {
    [IO.File]::Copy($From, $temp)
    if ([IO.File]::Exists($To)) {
      [IO.File]::Replace($temp, $To, $replaced)
    } else {
      [IO.File]::Move($temp, $To)
    }
  } finally {
    [IO.File]::Delete($temp)
    [IO.File]::Delete($replaced)
  }
}

if ((Get-Hash $orcaExe) -ne $manifest.executableSha256) { throw 'Orca.exe does not match the supported Windows x64 build.' }
$seen = @{}
$state = @{}
foreach ($file in $manifest.files) {
  if ($file.path -cnotmatch '^(app\.asar|app\.asar\.unpacked/out/main/[a-zA-Z0-9_.-]+(/[a-zA-Z0-9_.-]+)*\.js)$' -or
      $file.path -match '(^|/)\.\.?(/|$)' -or $seen.ContainsKey($file.path)) {
    throw "Invalid or duplicate package path: $($file.path)"
  }
  $seen[$file.path] = $true
  if ((Get-Hash (Join-Path $payload $file.path)) -ne $file.after) { throw "Candidate hash mismatch: $($file.path)" }
  $diskHash = Get-Hash (Join-Path $resourceRoot $file.path)
  if ($diskHash -ne $file.before -and $diskHash -ne $file.after) { throw "Unexpected installed file: $($file.path)" }
  $state[$file.path] = $diskHash
}
if (-not $seen.ContainsKey('app.asar')) { throw 'Candidate app.asar is missing.' }
$ordered = @($manifest.files | Where-Object { $_.path -ne 'app.asar' }) + @($manifest.files | Where-Object { $_.path -eq 'app.asar' })
$baseline = @($ordered | Where-Object { $state[$_.path] -ne $_.before }).Count -eq 0
$candidate = @($ordered | Where-Object { $state[$_.path] -ne $_.after }).Count -eq 0
if ($Mode -eq 'Verify') {
  if (-not $baseline -and -not $candidate) { throw 'Mixed state. Use Rollback with the saved baseline.' }
  [pscustomobject]@{ state = $(if ($baseline) { 'baseline' } else { 'candidate' }); appAsarSha256 = $state['app.asar']; files = $ordered.Count } | ConvertTo-Json -Compress
  return
}
if (Get-Process -Name Orca -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $orcaExe }) {
  throw 'This installation is running. Exit its Orca desktop before applying or rolling back.'
}
if ($Mode -eq 'Apply' -and $candidate) { Write-Output 'Already applied.'; return }
if ($Mode -eq 'Rollback' -and $baseline) { Write-Output 'Already at baseline.'; return }
if ($Mode -eq 'Apply' -and -not $baseline) { throw 'Restore the baseline before applying this candidate.' }

if ($Mode -eq 'Apply' -and -not (Test-Path -LiteralPath $backup)) {
  $stage = "$backup.$([guid]::NewGuid().ToString('N')).stage"
  [IO.Directory]::CreateDirectory($stage) | Out-Null
  foreach ($file in $ordered) {
    if ($file.before) { Copy-Atomic (Join-Path $resourceRoot $file.path) (Join-Path $stage $file.path) }
  }
  [IO.Directory]::Move($stage, $backup)
}
foreach ($file in $ordered) {
  if ($file.before -and (Get-Hash (Join-Path $backup $file.path)) -ne $file.before) {
    throw "Rollback copy missing or changed: $($file.path)"
  }
}

function Restore-Baseline {
  foreach ($file in $ordered) {
    $target = Join-Path $resourceRoot $file.path
    if ((Get-Hash $target) -eq $file.before) { continue }
    if ($file.before) {
      Copy-Atomic (Join-Path $backup $file.path) $target
    } else {
      [IO.File]::Delete($target)
    }
  }
}

if ($Mode -eq 'Rollback') {
  Restore-Baseline
} else {
  try {
    foreach ($file in $ordered) { Copy-Atomic (Join-Path $payload $file.path) (Join-Path $resourceRoot $file.path) }
  } catch {
    Restore-Baseline
    throw
  }
}
foreach ($file in $ordered) {
  $expected = if ($Mode -eq 'Rollback') { $file.before } else { $file.after }
  if ((Get-Hash (Join-Path $resourceRoot $file.path)) -ne $expected) { throw "Post-operation hash mismatch: $($file.path)" }
}
Write-Output "$Mode verified for $($ordered.Count) files."
