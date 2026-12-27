# Connect your mod

Players who have Mod Reports can then report a problem with your mod from inside the game. Players without it notice nothing: your mod needs no dependency, no code and no reference to this mod.

## Add one file

Create `About/ModReports.xml` in your mod:

```xml
<ModReports>
  <github>https://github.com/owner/repository</github>
</ModReports>
```

That is enough. Start the game, select a building of your mod and click the bug next to the information button.

Every line is optional, but a report needs at least one place to go:

| Line | Meaning |
|---|---|
| `server` | Address of [your report server](Server.md). The player sends the report with one button and needs no account |
| `statuses` | Public copy of the server's file with the states of all reports. It saves requests to the server |
| `github` | Your repository. The game opens a new issue with the text filled in and shows the zip file to drag onto the page |
| `discussions` | Page for discussions. A mod from the Workshop has its Steam discussions without this line |
| `namespaces` | List of your namespaces. Without it they are read from your assemblies |
| `facts` | Your static method that returns more text for the report |
| `warns` | Your static method that tells whether a thing has a problem now. The bug turns amber |

If a line is wrong, the game log names it in a warning that starts with `[Mod Reports]`.

## Add facts from your code

```xml
<ModReports>
  <server>https://reports.example.dev</server>
  <github>https://github.com/owner/repository</github>
  <facts>MyMod.Reports:Facts</facts>
  <warns>MyMod.Reports:HasProblem</warns>
</ModReports>
```

```csharp
namespace MyMod;

public static class Reports
{
    public static string Facts() => $"Hard mode: {MySettings.HardMode}";
    public static bool HasProblem(Thing thing) => thing is MyMachine { Stuck: true };
}
```

`HasProblem` runs in every frame while the player looks at the thing, so it must be fast.

## What a report contains

- the text of the player and, if given, an address for the answer and the Steam profile
- versions of your mod, the game and the system
- the first error that mentions your namespaces, and a short code that is equal for equal errors
- the selected things with their saved state
- other mods that change the same methods as yours
- a zip file with the log, the mod list, the settings of your mod, a screenshot and, if the player agrees, the latest save

The names of the player's account and computer are removed from all texts. A save and a screenshot can still show names that the player chose. Do not publish the files.
