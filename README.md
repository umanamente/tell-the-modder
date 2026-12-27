# Mod Reports

A RimWorld 1.7 mod that lets players report a problem to the author of any connected mod without leaving the game. The name is a working title.

- **Players** click the bug next to the information button, or "Report a problem" in the menu. The answer of the author appears in the main menu.
- **Authors** add one small file to their mod. See [Connect your mod](Docs/Connect.md).

## Build

You need .NET SDK 10.

```powershell
dotnet build Source -c Release   # writes the mod to artifacts/ModReports
dotnet test Tests
```

| Folder | Content |
|---|---|
| `Source/` | The code |
| `Mod/` | Everything else that goes into the game: About, translations, texture |
| `Tests/` | Unit tests. `Tests/Game` holds the check inside the game |
| `Docs/` | Guide for authors of other mods |
