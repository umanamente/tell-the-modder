# Mod Reports

A RimWorld 1.7 mod that lets players report a problem to the author of any connected mod without leaving the game.

- **Players** click the bug next to the information button, or "Report a problem" in the menu. The answer of the author appears in the main menu.
- **Authors** add one small file to their mod. See [Connect your mod](Docs/Connect.md). Reports go to GitHub or Steam, or to [your own server](Docs/Server.md). There is no shared server.

## Build

You need .NET SDK 10.

```powershell
dotnet build Source -c Release   # writes the mod to artifacts/ModReports
dotnet test Tests
cd Server; node --test            # the report server
```

| Folder | Content |
|---|---|
| `Source/` | The code |
| `Mod/` | Everything else that goes into the game: About, translations, texture |
| `Tests/` | Unit tests. `Tests/Game` holds the check inside the game |
| `Server/` | Report server that an author runs on Cloudflare |
| `Docs/` | Guides for authors of other mods |

## License

[MIT](LICENSE)
