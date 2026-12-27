# Builds the mod, starts a separate copy of the game with four small test mods and checks the whole way of a report.
# Uses no mouse and does not touch the saves or settings of the player. Results: .local/game-test/profile.
param(
  [Parameter(Mandatory)] [string] $Game,       # folder of RimWorld
  [string] $Language = 'English',
  [string] $Server = "$PSScriptRoot/../../Server", # another version of the report server
  [switch] $MyMods                             # run with the mods from Steam that the player has switched on
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot/../..").Path
$work = "$root/.local/game-test"; $copy = "$work/Game"; $profile = "$work/profile"
$harmony = (Resolve-Path "$Game/../../workshop/content/294100/2009463077").Path

dotnet build "$PSScriptRoot" -c Release -v quiet -nologo
if ($LASTEXITCODE) { throw 'The build failed' }

# The copy keeps the game apart from the mods of the player.
if (-not (Test-Path "$copy/RimWorld.exe")) {
  New-Item -ItemType Directory -Force "$copy/Data" | Out-Null
  Get-ChildItem $Game -File | Copy-Item -Destination $copy
  Copy-Item "$Game/Data/Core" "$copy/Data/Core" -Recurse
  if (Test-Path "$Game/vulkan") { Copy-Item "$Game/vulkan" "$copy/vulkan" -Recurse }
}
foreach ($old in "$copy/Mods", $profile) { if (Test-Path $old) { Remove-Item $old -Recurse -Force } }
New-Item -ItemType Directory -Force "$copy/Mods", "$profile/Config" | Out-Null
Copy-Item $harmony "$copy/Mods/Harmony" -Recurse
Copy-Item "$root/artifacts/TellTheModder" "$copy/Mods/TellTheModder" -Recurse
foreach ($mod in 'Farm', 'Plain', 'Broken', 'Quiet') { Copy-Item "$PSScriptRoot/$mod" "$copy/Mods/Test$mod" -Recurse }
New-Item -ItemType Directory -Force "$copy/Mods/TestFarm/Assemblies" | Out-Null
Copy-Item "$root/artifacts/probe/TellTheModder.Probe.dll" "$copy/Mods/TestFarm/Assemblies"

$expansions = @()
if ($MyMods) {
  $mine = ([xml](Get-Content "$env:USERPROFILE/AppData/LocalLow/Ludeon Studios/RimWorld by Ludeon Studios/Config/ModsConfig.xml")).ModsConfigData.activeMods.li
  $found = @{}
  foreach ($about in Get-ChildItem "$Game/../../workshop/content/294100/*/About/About.xml") {
    $meta = ([xml](Get-Content -LiteralPath $about -Raw)).ModMetaData
    $found["$($meta.packageId)".ToLower()] = $about.Directory.Parent
  }
  $mine = @($mine | Where-Object { $found[$_] -and $_ -ne 'brrainz.harmony' })
  foreach ($mod in $mine) {
    Copy-Item -LiteralPath $found[$mod].FullName "$copy/Mods/$($found[$mod].Name)" -Recurse
    # The game knows the Steam page of a local copy only from this file.
    Set-Content "$copy/Mods/$($found[$mod].Name)/About/PublishedFileId.txt" $found[$mod].Name
  }
  $expansions = 'Royalty', 'Biotech', 'Odyssey' | Where-Object { Test-Path "$Game/Data/$_" }
  foreach ($name in $expansions) { if (-not (Test-Path "$copy/Data/$name")) { Copy-Item "$Game/Data/$name" "$copy/Data/$name" -Recurse } }
  $expansions = @($expansions | ForEach-Object { 'ludeon.rimworld.' + $_.ToLower() })
}

$version = (Get-Content "$Game/Version.txt" -Raw).Trim()
$mods = 'brrainz.harmony', 'ludeon.rimworld', 'umanamente.tellthemodder', 'test.farm', 'test.lamp', 'test.broken', 'test.quiet'
if ($MyMods) { $mods = @('brrainz.harmony', 'ludeon.rimworld') + $expansions + $mine + 'umanamente.tellthemodder', 'test.farm' }
"<ModsConfigData><version>$version</version><activeMods>$(-join ($mods | ForEach-Object { "<li>$_</li>" }))</activeMods><knownExpansions>$(-join ($expansions | ForEach-Object { "<li>$_</li>" }))</knownExpansions></ModsConfigData>" |
  Set-Content "$profile/Config/ModsConfig.xml" -Encoding UTF8
$folder = if ($Language -eq 'English') { $Language } else { (Get-ChildItem "$copy/Data/Core/Languages" -Filter "$Language (*").BaseName }
"<PrefsData><volumeMaster>0</volumeMaster><runInBackground>true</runInBackground><fullscreen>false</fullscreen><devMode>false</devMode><screenWidth>1280</screenWidth><screenHeight>800</screenHeight><langFolderName>$folder</langFolderName></PrefsData>" |
  Set-Content "$profile/Config/Prefs.xml" -Encoding UTF8

$node = Start-Process node -ArgumentList "`"$PSScriptRoot/server.mjs`"", "`"$((Resolve-Path $Server).Path)`"", "`"$profile/server.log`"" -WindowStyle Hidden -PassThru
try {
  $run = Start-Process "$copy/RimWorld.exe" -ArgumentList "`"-savedatafolder=$profile`"", '-NoCrashDialog', '-quicktest', $(if ($MyMods) { '-manymods' } else { '-fourmods' }), '-logFile', "`"$profile/Player.log`"" -WorkingDirectory $copy -PassThru
  if (-not $run.WaitForExit(900000)) { Stop-Process -Id $run.Id; throw 'The game did not finish in 15 minutes' }
}
finally { Stop-Process -Id $node.Id -ErrorAction SilentlyContinue }
if (-not (Test-Path "$profile/result.txt")) { throw "The game ended without a result, see $profile/Player.log" }
$result = Get-Content "$profile/result.txt"
$result
if ($result -match '^FAIL') { exit 1 }
