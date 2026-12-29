# Tell the Modder

A RimWorld 1.7 mod that lets players report a problem with any mod from inside the game. [Get it on the Steam Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3864158978).

- **Players** click the bug next to the information button, or "Report a problem" in the menu. If the author runs a report server, the answer appears in the main menu.
- **Any mod** works at once: the report opens on its GitHub or Steam page with the text ready. The log and other files can go to the player's Google Drive, Dropbox or GitHub.
- **Authors** can add one small file to their mod. See [Connect your mod](Docs/Connect.md). Reports go to GitHub or Steam, or to [your own server](Docs/Server.md), free on Cloudflare or on your own computer. If you use n8n or Discord, a [webhook](Docs/Connect.md#send-reports-to-a-webhook) works without a server. The server tells you on GitHub, in Telegram, in Discord, by e-mail or through a webhook. There is no shared server. The [protocol](Docs/Protocol.md) is open, so any other server works too.

![The way of a report from the player to the author and back](https://umanamente.github.io/tell-the-modder/journey/english.svg)

## Build

You need .NET SDK 10.

```powershell
dotnet build Source -c Release   # writes the mod to artifacts/TellTheModder
dotnet test Tests
cd Server; node --test            # the report server
```

| Folder | Content |
|---|---|
| `Source/` | The code |
| `Mod/` | Everything else that goes into the game: About, translations, texture |
| `Tests/` | Unit tests. `Tests/Game` holds the check inside the game |
| `Mod/Database/` | GitHub repositories of other mods. `Found.xml` is written by `node Tools/find-mods.mjs` |
| `Server/` | Report server that an author runs on Cloudflare or with Docker |
| `Docs/` | Guides for authors of other mods |
| `Site/` | Home page and privacy policy |
| `Steam/` | Pictures and texts of the Workshop page in 30 languages. See [Steam](Steam/README.md) |

## License

[MIT](LICENSE)
