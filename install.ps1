<#
.SYNOPSIS
  better-firefox-bar installer (Windows).
  Mirrors install.sh: installs the program-dir bootstrap + sandbox pref and
  the profile files (chrome/JS/bangs.uc.js, chrome/bangs.json,
  chrome/utils/chrome.manifest) for Firefox / LibreWolf / Zen.
  Run from an ELEVATED PowerShell (program dir is under Program Files).
  NOTE: developed and tested on Linux; Windows paths are best-effort.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install.ps1
  powershell -ExecutionPolicy Bypass -File .\install.ps1 -Browser firefox -Uninstall
#>
param(
  [ValidateSet('auto','firefox','librewolf','zen')][string]$Browser = 'auto',
  [string]$ProgramDir = '',
  [string]$ProfileDir = '',
  [switch]$Uninstall,
  [switch]$DryRun,
  [switch]$Theme
)
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$MarkStart = '// ---- better-firefox-bar bootstrap ----'
$MarkEnd = '// ---- end better-firefox-bar bootstrap ----'
$LegacyStart = '// ---- bangs-librewolf bootstrap ----'
$LegacyEnd = '// ---- end bangs-librewolf bootstrap ----'
$Legacy2Start = '// ---- gecko-search-shortcuts bootstrap ----'
$Legacy2End = '// ---- end gecko-search-shortcuts bootstrap ----'
$SandboxLine = 'pref("general.config.sandbox_enabled", false);'
$Stamp = Get-Date -Format 'yyyyMMddHHmmss'
$script:InstalledAny = $false

function Say($m) { Write-Host $m }
function Run([scriptblock]$sb, [string]$desc) {
  if ($DryRun) { Say "DRY: $desc" } else { Say "+ $desc"; & $sb }
}
function Backup($f) {
  if ((Test-Path $f) -and -not $DryRun) { Copy-Item $f "$f.bak-$Stamp"; Say "backup: $f.bak-$Stamp" }
}
function Admin-OrDie {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $p = New-Object Security.Principal.WindowsPrincipal($id)
  if (-not $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Not elevated. Re-run PowerShell as Administrator (program dir is under Program Files).'
  }
}

function Find-ProfileFromIni($ini) {
  $fb = $null; $def = $null; $path = ''; $rel = '1'; $isdef = '0'
  foreach ($line in (Get-Content $ini) + @('')) {
    if (($line -match '^\[') -or ($line -match '^\s*$')) {
      if ($path) {
        if (-not $fb) { $fb = @{ Path = $path; Rel = $rel } }
        if ($isdef -eq '1') { $def = @{ Path = $path; Rel = $rel } }
      }
      $path = ''; $rel = '1'; $isdef = '0'
      if ($line -match '^\s*$') { continue }
    }
    if ($line -match '^Path=(.*)') { $path = $Matches[1] }
    elseif ($line -match '^IsRelative=(.*)') { $rel = $Matches[1] }
    elseif ($line -match '^Default=(.*)') { $isdef = $Matches[1] }
  }
  $pick = if ($def) { $def } else { $fb }
  if (-not $pick) { return $null }
  if ($pick.Rel -eq '0') { return $pick.Path }
  return (Join-Path (Split-Path $ini) $pick.Path)
}

function Browser-Paths($name) {
  $pf = ${env:ProgramFiles}; $roots = @()
  switch ($name) {
    'firefox'   { $roots = @("$pf\Mozilla Firefox", "$env:APPDATA\Mozilla\Firefox") }
    'librewolf' { $roots = @("$pf\LibreWolf", "$env:LOCALAPPDATA\LibreWolf", "$env:APPDATA\LibreWolf", "$env:USERPROFILE\.librewolf") }
    'zen'       { $roots = @("$pf\Zen Browser", "$env:APPDATA\Zen") }
  }
  $prog = $null; $ini = $null
  foreach ($r in $roots) {
    if ((Test-Path (Join-Path $r 'mozilla.cfg')) -or (Test-Path (Join-Path $r 'firefox.exe')) -or (Test-Path (Join-Path $r 'librewolf.exe')) -or (Test-Path (Join-Path $r 'zen.exe'))) { $prog = $r; break }
  }
  foreach ($r in $roots) {
    foreach ($cand in @((Join-Path $r 'profiles.ini'), (Join-Path $r 'librewolf\profiles.ini'))) {
      if (Test-Path $cand) { $ini = $cand; break }
    }
    if ($ini) { break }
  }
  @{ Program = $prog; Ini = $ini }
}

function Ensure-SandboxPref($prefDir) {
  $f = Join-Path $prefDir 'config-prefs.js'
  Run { New-Item -ItemType Directory -Force -Path $prefDir | Out-Null } "mkdir $prefDir"
  if (-not (Test-Path $f)) {
    $content = "pref(`"general.config.obscure_value`", 0);`npref(`"general.config.filename`", `"config.js`");`n$SandboxLine`n"
    Run { Set-Content -Path $f -Value $content -Encoding ascii } "write $f"
  } elseif (-not (Select-String -Path $f -Pattern 'sandbox_enabled' -Quiet)) {
    Backup $f; Run { Add-Content -Path $f -Value $SandboxLine -Encoding ascii } "append sandbox pref to $f"
  }
}

function Install-Program($dir) {
  Say "== program: $dir"; if (-not $DryRun) { Admin-OrDie }
  $moz = Join-Path $dir 'mozilla.cfg'; $cfg = Join-Path $dir 'config.js'
  $boot = Get-Content (Join-Path $Root 'bootstrap.js') -Raw
  if (Test-Path $moz) {
    Backup $moz
    if (Has-Block $moz) { Strip-Block $moz; Say '  replaced existing bootstrap in mozilla.cfg' }
    Run { Add-Content -Path $moz -Value $boot -Encoding ascii } "append bootstrap to mozilla.cfg"
    $pre = Join-Path $dir 'defaults\pref'; $ac = Join-Path $pre 'autoconfig.js'
    Run { New-Item -ItemType Directory -Force -Path $pre | Out-Null } "mkdir $pre"
    if (Test-Path $ac) {
      if (-not (Select-String -Path $ac -Pattern 'sandbox_enabled' -Quiet)) { Backup $ac; Run { Add-Content -Path $ac -Value $SandboxLine -Encoding ascii } "append sandbox pref to autoconfig.js" }
    } else { Ensure-SandboxPref $pre }
  } else {
    $pre = Join-Path $dir 'defaults\pref'
    Run { New-Item -ItemType Directory -Force -Path $pre | Out-Null } "mkdir $pre"
    if (Test-Path $cfg) {
      Backup $cfg
      if (Has-Block $cfg) { Strip-Block $cfg; Say '  replaced existing bootstrap in config.js' }
      Run { Add-Content -Path $cfg -Value $boot -Encoding ascii } 'append bootstrap to config.js'
    }
    else { Run { Copy-Item (Join-Path $Root 'bootstrap.js') $cfg } "cp bootstrap.js config.js" }
    Ensure-SandboxPref $pre
  }
}

function Install-Profile($dir) {
  Say "== profile: $dir"
  $jsDir = Join-Path $dir 'chrome\JS'; $utDir = Join-Path $dir 'chrome\utils'
  Run { New-Item -ItemType Directory -Force -Path $jsDir, $utDir | Out-Null } "mkdir chrome dirs"
  $dstJs = Join-Path $jsDir 'bangs.uc.js'; $dstJson = Join-Path $dir 'chrome\bangs.json'
  Backup $dstJs; Backup $dstJson
  Run { Copy-Item (Join-Path $Root 'dist\bangs.uc.js') $dstJs -Force } "cp bangs.uc.js"
  Run { Copy-Item (Join-Path $Root 'dist\bangs.json') $dstJson -Force } "cp bangs.json"
  $man = Join-Path $utDir 'chrome.manifest'
  if ((Test-Path $man) -and (Select-String -Path $man -Pattern '^content userscripts' -Quiet)) { Say '  chrome.manifest already registers userscripts' }
  elseif (Test-Path $man) { Backup $man; Run { Add-Content -Path $man -Value 'content userscripts ../JS/' -Encoding ascii } 'append manifest line' }
  else { Run { Set-Content -Path $man -Value 'content userscripts ../JS/' -Encoding ascii } 'write chrome.manifest' }
  if ($Theme) {
    Say "== theme: $dir"
    foreach ($css in @('userChrome.css','userContent.css')) {
      $dst = Join-Path $dir "chrome\$css"; Backup $dst
      Run { Copy-Item (Join-Path $Root "theme\compact-urlbar\$css") $dst -Force } "cp $css"
    }
    $dstDomain = Join-Path $jsDir 'domainbar.uc.js'; Backup $dstDomain
    Run { Copy-Item (Join-Path $Root 'theme\compact-urlbar\domainbar.uc.js') $dstDomain -Force } "cp domainbar.uc.js"
    $uj = Join-Path $dir 'user.js'; $pref = 'user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);'
    if ((Test-Path $uj) -and (Select-String -Path $uj -Pattern 'legacyUserProfileCustomizations.stylesheets' -Quiet)) { Say '  user.js already enables stylesheets' }
    elseif (Test-Path $uj) { Backup $uj; Run { Add-Content -Path $uj -Value $pref -Encoding ascii } 'append stylesheets pref to user.js' }
    else { Run { Set-Content -Path $uj -Value $pref -Encoding ascii } 'write user.js stylesheets pref' }
  }
}

function Has-Block($f) {
  if (-not (Test-Path $f)) { return $false }
  $text = Get-Content $f -Raw
  if (-not $text) { return $false }
  return $text.Contains($MarkStart) -or $text.Contains($LegacyStart) -or $text.Contains($Legacy2Start)
}
function Strip-Block($f) {
  $text = Get-Content $f -Raw
  $text = $text -replace "(?s)$( [regex]::Escape($MarkStart) ).*?$( [regex]::Escape($MarkEnd) )\r?\n?", ''
  $text = $text -replace "(?s)$( [regex]::Escape($LegacyStart) ).*?$( [regex]::Escape($LegacyEnd) )\r?\n?", ''
  $text = $text -replace "(?s)$( [regex]::Escape($Legacy2Start) ).*?$( [regex]::Escape($Legacy2End) )\r?\n?", ''
  Run { Set-Content -Path $f -Value $text -Encoding ascii -NoNewline } "strip bootstrap block from $f"
}
function Uninstall-Program($dir) {
  Say "== uninstall program: $dir"; if (-not $DryRun) { Admin-OrDie }
  foreach ($f in @((Join-Path $dir 'mozilla.cfg'), (Join-Path $dir 'config.js'))) {
    if (Has-Block $f) { Backup $f; Strip-Block $f }
  }
  foreach ($f in @((Join-Path $dir 'defaults\pref\config-prefs.js'), (Join-Path $dir 'defaults\pref\autoconfig.js'))) {
    if ((Test-Path $f) -and (Select-String -Path $f -Pattern ([regex]::Escape($SandboxLine)) -Quiet)) {
      Backup $f
      Run { (Get-Content $f | Where-Object { $_ -ne $SandboxLine }) | Set-Content $f -Encoding ascii } "remove sandbox pref from $f"
    }
  }
}
function Uninstall-Profile($dir) {
  Say "== uninstall profile: $dir"
  $rels = @('chrome\JS\bangs.uc.js','chrome\JS\domainbar.uc.js','chrome\bangs.json')
  if ($Theme) { $rels += @('chrome\userChrome.css','chrome\userContent.css') }
  foreach ($rel in $rels) {
    $f = Join-Path $dir $rel
    if (Test-Path $f) {
      $bak = Get-ChildItem "$f.bak-*" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
      if ($bak) { Run { Copy-Item $bak.FullName $f -Force } "restore $($bak.FullName)" }
      else { Run { Remove-Item $f } "rm $f" }
    }
  }
}

function Do-Browser($name) {
  $paths = Browser-Paths $name
  $prog = if ($ProgramDir) { $ProgramDir } else { $paths.Program }
  $prof = if ($ProfileDir) { $ProfileDir } elseif ($paths.Ini) { Find-ProfileFromIni $paths.Ini } else { $null }
  if (-not $prog) { Say "== ${name}: no program dir found, skipped (use -ProgramDir)"; return }
  if (-not $prof) { Say "== ${name}: program=$prog but no profile found, skipped (use -ProfileDir)"; return }
  if ($Uninstall) { Uninstall-Program $prog; Uninstall-Profile $prof }
  else { Install-Program $prog; Install-Profile $prof }
  $script:InstalledAny = $true
  Say "== ${name}: done"
}

if ($Theme) { foreach ($f in @('theme\compact-urlbar\userChrome.css','theme\compact-urlbar\userContent.css','theme\compact-urlbar\domainbar.uc.js')) { if (-not (Test-Path (Join-Path $Root $f))) { throw "missing $f - clone the repo" } } }
foreach ($f in @('dist\bangs.uc.js','dist\bangs.json','bootstrap.js')) {
  if (-not (Test-Path (Join-Path $Root $f))) { throw "missing $f — clone the repo (dist/ is committed)" }
}
switch ($Browser) {
  'auto' { foreach ($b in @('firefox','librewolf','zen')) { Do-Browser $b } }
  default { Do-Browser $Browser }
}
if (-not $InstalledAny) { throw 'Nothing installed (no usable browser found above). Nothing was changed.' }
if ($Uninstall) { Say 'Uninstalled. Restart the browser.' }
else { Say 'Done. Restart the browser, then check about:config -> bangs.loaded' }
