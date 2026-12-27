# Run your report server

With a server of your own, players send a report with one button and read your answer in the game. The server turns each report into an issue in your private GitHub repository. It runs on the free plan of Cloudflare, without a payment card.

You need a GitHub account and a Cloudflare account. One server can serve all your mods.

## Set it up

1. Create a **private** GitHub repository for the reports, for example `my-mod-reports`.
2. [Create a GitHub token](https://github.com/settings/personal-access-tokens/new?name=Tell+the+Modder&expires_in=366&issues=write). Under "Repository access" choose "Only select repositories" and pick that repository. The permission "Issues: read and write" is already filled in.
3. Deploy the server:

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/umanamente/tell-the-modder/tree/main/Server)

   Enter the repository as `REPOSITORY`, for example `owner/my-mod-reports`, and the token as `GITHUB_TOKEN`.
4. Open the address of the server. The page says that it is ready, or which step is missing.
5. Copy the line from that page into `About/TellTheModder.xml` of your mod. See [Connect your mod](Connect.md).

### Without the button

You need Node.js 22 and pnpm. Write your repository into `Server/wrangler.toml`, then run in the folder `Server`:

```powershell
pnpm install
pnpm wrangler login
pnpm run deploy
pnpm wrangler secret put GITHUB_TOKEN
```

## Answer a player

Write a comment in the issue. Players see only comments that start with `/reply`, at a start of the game one or two hours later.

- `/reply Fixed in the next version` goes to every player whose report is in the issue.
- `/reply 12 Which field was it?` goes only to the player of report 12. The player can answer, and the answer appears in the issue.

Reports with the same error become comments of one issue.

## States

Players see the state of their report. It follows from the issue:

| Issue | State |
|---|---|
| Open | Received |
| Open, label `accepted` | Accepted |
| Open, label `question` | Waiting for the player |
| Closed as completed | Fixed, in the version named by the milestone |
| Closed as not planned | Declined |
| Closed as duplicate | Duplicate |

`GET /v1/statuses` returns all states in one public file. It holds no text of players, and the replies in it are encrypted. A comment `/public Short title` adds a title to the issue in that file, so your website can list known problems.

## Limits

The variables of the Worker set how many reports are accepted: 5 a day from one player and 200 a day in total. Files are deleted after 90 days. The free storage holds 1 GB, about a hundred reports of the largest size. When it is full, reports still arrive, but without files.

If the server refuses reports, the game says so before the player sends anything and offers GitHub or Steam.

## Your duties

Reports hold data of players: what they wrote, their log and mod list, a screenshot, and if they agree a save, a Steam profile and an address for the answer. You decide who sees them and how long they stay. Keep the repository private, and delete a report when its player asks for that.

The server never stores the network address of a player. It keeps a hash for the daily limit, which changes every day and is removed after two days.

The token expires after a year at most. Two weeks before that day the server opens an issue to remind you.
