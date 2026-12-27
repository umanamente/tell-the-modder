# Builds the mod, starts a separate copy of the game with three small test mods and checks the whole way of a report.
# Uses no mouse and does not touch the saves or settings of the player. Results: .local/game-test/profile.
param(
  [Parameter(Mandatory)] [string] $Game,       # folder of RimWorld
  [Parameter(Mandatory)] [string] $Server,     # repository of the report server
  [string] $Language = 'English'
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
Copy-Item "$root/artifacts/ModReports" "$copy/Mods/ModReports" -Recurse
foreach ($mod in 'Farm', 'Plain', 'Broken') { Copy-Item "$PSScriptRoot/$mod" "$copy/Mods/Test$mod" -Recurse }
New-Item -ItemType Directory -Force "$copy/Mods/TestFarm/Assemblies" | Out-Null
Copy-Item "$root/artifacts/probe/ModReports.Probe.dll" "$copy/Mods/TestFarm/Assemblies"

$version = (Get-Content "$Game/Version.txt" -Raw).Trim()
$mods = 'brrainz.harmony', 'ludeon.rimworld', 'umanamente.modreports', 'test.farm', 'test.lamp', 'test.broken'
"<ModsConfigData><version>$version</version><activeMods>$(-join ($mods | ForEach-Object { "<li>$_</li>" }))</activeMods><knownExpansions /></ModsConfigData>" |
  Set-Content "$profile/Config/ModsConfig.xml" -Encoding UTF8
$folder = if ($Language -eq 'English') { $Language } else { (Get-ChildItem "$copy/Data/Core/Languages" -Filter "$Language (*").BaseName }
"<PrefsData><volumeMaster>0</volumeMaster><runInBackground>true</runInBackground><fullscreen>false</fullscreen><devMode>false</devMode><screenWidth>1280</screenWidth><screenHeight>800</screenHeight><langFolderName>$folder</langFolderName></PrefsData>" |
  Set-Content "$profile/Config/Prefs.xml" -Encoding UTF8

$node = Start-Process node -ArgumentList "`"$PSScriptRoot/server.mjs`"", "`"$Server`"", "`"$profile/server.log`"" -WindowStyle Hidden -PassThru
try {
  $run = Start-Process "$copy/RimWorld.exe" -ArgumentList "`"-savedatafolder=$profile`"", '-NoCrashDialog', '-quicktest', '-logFile', "`"$profile/Player.log`"" -WorkingDirectory $copy -PassThru
  if (-not $run.WaitForExit(300000)) { Stop-Process -Id $run.Id; throw 'The game did not finish in five minutes' }
}
finally { Stop-Process -Id $node.Id -ErrorAction SilentlyContinue }
if (-not (Test-Path "$profile/result.txt")) { throw "The game ended without a result, see $profile/Player.log" }
$result = Get-Content "$profile/result.txt"
$result
if ($result -match '^FAIL') { exit 1 }
