# Connect your mod

Players who have Tell the Modder can then report a problem with your mod from inside the game. Players without it notice nothing: your mod needs no dependency, no code and no reference to this mod.

## Choose how you get reports

![The way of a report from the player to the author and back](https://umanamente.github.io/tell-the-modder/journey/english.svg)

| Way | Reports arrive | You set up | The player | Your answer in the game |
|---|---|---|---|---|
| [Nothing](#without-the-file) | in your GitHub issues or Steam discussions | nothing | sends the text with an own account | no |
| [One file](#add-one-file) | the same, and the right page for sure | one line | sends the text with an own account | no |
| [Webhook](#send-reports-to-a-webhook) | in n8n, Make, a private Discord channel or your own script, and from there anywhere | one line and that address | one button, no account | no |
| [Report server on Cloudflare](Server.md) | in GitHub, Telegram, Discord, e-mail or a webhook, several at once and different ones for each mod | a free account, no payment card | one button, no account | yes |
| [Report server of your own](Server.md#c-your-own-computer) | the same | Docker or Node.js on a computer that is always on, and a domain | one button, no account | yes |

You can start with nothing and change it with any update of your mod. Not sure? Take the server on Cloudflare if you want to answer players, and one file if you are content with GitHub or Steam.

## Without the file

Players can report a problem with your mod even if you do nothing. The text then goes to your GitHub issues or your Steam discussions, and the player sends it with their own account. The Steam page comes from the game. The repository comes from [our list](../Mod/Database/Found.xml), which is made from the links on Workshop pages and the files `About/PublishedFileId.txt` on GitHub, or from `<url>` in your `About.xml`.

Before a player reports on a repository that you did not name yourself, the game asks GitHub how alive it is. The button turns amber and says why if:

- the link is not proven, for example because it comes from `<url>` or the repository could be a copy
- the last commit is older than 18 months and at least 5 issues and pull requests are open

The button is off if the repository is gone, archived or takes no issues. A repository from your own file, described below, is never checked.

If the repository is wrong or missing, add a line to [Corrections.xml](../Mod/Database/Corrections.xml) or connect your mod. If you want no reports from this mod, add the file below with `<off />` as its only line.

## Add one file

Create `About/TellTheModder.xml` in your mod:

```xml
<TellTheModder>
  <github>https://github.com/owner/repository</github>
</TellTheModder>
```

That is enough. Start the game, select a building of your mod and click the bug next to the information button.

Every line is optional, but a report needs at least one place to go:

| Line | Meaning |
|---|---|
| `off` | No reports for this mod. Write it as `<off />` |
| `server` | Address of [your report server](Server.md). The player sends the report with one button and needs no account |
| `webhook` | Address that takes a report as one request, for example in n8n. For authors [without a server](#send-reports-to-a-webhook) |
| `statuses` | Public copy of the server's file with the states of all reports. It saves requests to the server |
| `github` | Your repository. The game opens a new issue with the text filled in and shows the zip file to drag onto the page |
| `discussions` | Page for discussions: a forum, a Discord invitation, another issue tracker. The game copies the text and opens the page. A mod from the Workshop has its Steam discussions without this line |
| `namespaces` | List of your namespaces. Without it they are read from your assemblies |
| `facts` | Your static method that returns more text for the report |
| `warns` | Your static method that tells whether a thing has a problem now. The bug turns amber |

Lines keep their meaning in all later versions, so a file that works today never has to be changed.

If a line is wrong, the game log names it in a warning that starts with `[Tell the Modder]`.

## Send reports to a webhook

If you have n8n, Make, a script on your website or a private Discord channel, reports can go there without a server of ours:

```xml
<TellTheModder>
  <webhook>https://n8n.example.com/webhook/my-mod-reports</webhook>
  <github>https://github.com/owner/repository</github>
</TellTheModder>
```

The player sends the report with one button and needs no account. If the address does not answer, the game offers the GitHub or Steam page instead.

**The address is public.** It lies in the files of your mod, so anybody can find it and send something to it. Use an address that can only take reports, and never one with a password or a token that opens more. For the same reason a mod cannot send to Telegram, e-mail or a private repository by itself. n8n and [our server](Server.md) can.

| | Webhook | [Report server](Server.md) |
|---|---|---|
| You need | an address that takes a `POST` | a free Cloudflare account or a computer of your own |
| Your answer appears in the game | no, only through the address that the player gives | yes |
| Equal errors become one issue | no | yes |
| A report waits if a service is down | no, the player sees an error | yes |
| Limits against spam | only yours | yes |

### n8n

1. Create a workflow with the node "Webhook". Set the method to `POST`, the authentication to "None" and "Respond" to "Immediately".
2. Publish the workflow and copy the **production** address into `<webhook>`. The test address works only while you watch.
3. Connect what you like, for example Telegram, e-mail or a table. The texts are in `{{ $json.body.text }}` and so on, the zip file is the binary field `archive`.

### Discord

Use the address of a webhook of a private channel: channel settings, Integrations, Webhooks. The game writes a message with the zip file, also into a forum. Who finds the address can write into the channel, and can even rename or delete the webhook, because Discord asks for nothing else. Nobody can read the channel with it. If that happens, make a new webhook and update your mod.

### The request

One `POST` with `multipart/form-data`. Every status from 200 to 299 means that the report has arrived. With `413` the game sends it again without the file.

| Field | Meaning |
|---|---|
| `schema` | Always `1` |
| `title` | First line of the report |
| `text` | What the player wrote |
| `mod`, `modName`, `modVersion` | Package id, name and version of your mod |
| `contact`, `steam` | Address for the answer and Steam profile, only if the player gave them |
| `gameVersion`, `system`, `language`, `selected` | Facts about the game |
| `firstError`, `fingerprint` | First error of your mod in the log, and a code that is equal for equal errors |
| `summary` | Longer facts: errors, conflicts, selected things |
| `save` | Link to a zip file with the latest save, only if the player gave it |
| `archive` | The zip file, usually up to 10 MB |

Fields can be empty, and new ones can be added.

## Add facts from your code

```xml
<TellTheModder>
  <server>https://reports.example.dev</server>
  <github>https://github.com/owner/repository</github>
  <facts>MyMod.Reports:Facts</facts>
  <warns>MyMod.Reports:HasProblem</warns>
</TellTheModder>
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
- a zip file with the log, the mod list, the settings of your mod and a screenshot
- if the player agrees, a link to the latest save in the Google Drive or Dropbox of the player. The player can delete it there, so download it soon

The names of the player's account and computer are removed from all texts. In the settings of your mod only switches and numbers stay readable. Any other text is replaced with `[hidden, 24 characters]`, because it can be a key or a password. If you need such a value, return it from `Facts`, but never a secret. Keys found in the settings are also removed from the logs and the save. A save and a screenshot can still show names that the player chose. Do not publish the files.
