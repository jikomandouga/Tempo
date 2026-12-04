# Tempo Watch helper (DESIGN.md 3.6): prints one JSON line every few seconds.
#  {"t":"env", ...}  where Steam and GOG games are (at start and every 10 minutes)
#  {"t":"tick", "steam": <running Steam app id or 0>, "procs": [{"n": name, "p": path}]}
# Read-only: it never changes anything on the PC.
param([int]$IntervalSec = 5)
$ErrorActionPreference = 'SilentlyContinue'
# Japanese Windows defaults to Shift-JIS; game titles and paths must reach Node as UTF-8.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

function Write-Env {
  $steam = (Get-ItemProperty 'HKCU:\Software\Valve\Steam' -Name SteamPath).SteamPath
  $gog = @()
  foreach ($k in @('HKLM:\SOFTWARE\WOW6432Node\GOG.com\Games', 'HKLM:\SOFTWARE\GOG.com\Games')) {
    Get-ChildItem $k | ForEach-Object {
      $g = Get-ItemProperty $_.PSPath
      if ($g.path) { $gog += @{ dir = [string]$g.path; name = [string]$g.gameName } }
    }
  }
  $xbox = @(Get-PSDrive -PSProvider FileSystem | ForEach-Object { Join-Path $_.Root 'XboxGames' } | Where-Object { Test-Path $_ })
  @{ t = 'env'; steamPath = [string]$steam; gog = $gog; xbox = $xbox } | ConvertTo-Json -Compress -Depth 4
}

$win = $env:windir.ToLower()
$i = 0
while ($true) {
  if ($i % 120 -eq 0) { Write-Env }
  $i++
  $steamId = [int](Get-ItemProperty 'HKCU:\Software\Valve\Steam' -Name RunningAppID).RunningAppID
  $procs = @(Get-Process | Where-Object { -not $_.Path -or -not $_.Path.ToLower().StartsWith($win) } | ForEach-Object {
      @{ n = $_.ProcessName; p = [string]$_.Path }
    })
  @{ t = 'tick'; steam = $steamId; procs = $procs } | ConvertTo-Json -Compress -Depth 3
  Start-Sleep -Seconds $IntervalSec
}
