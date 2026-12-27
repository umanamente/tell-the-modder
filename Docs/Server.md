# Run your report server

With a server of your own, players send a report with one button and read your answer in the game. The server turns each report into an issue in your private GitHub repository. It runs on the free plan of Cloudflare, without a payment card, or on a computer of your own. One server can serve all your mods.

## Before you start

1. [Create a private GitHub repository](https://github.com/new?name=my-mod-reports&visibility=private) for the reports. It stays empty, you put no code there.
2. [Create a GitHub token](https://github.com/settings/personal-access-tokens/new?name=Tell+the+Modder&expires_in=366&issues=write). Under "Repository access" choose "Only select repositories" and pick that repository. The permission "Issues: read and write" is already filled in. Copy the token.

Then choose one way:

| Way | Good for you if | You need |
|---|---|---|
| [A. Button](#a-button) | you want to do everything in the browser | a free Cloudflare account |
| [B. One command](#b-one-command) | you want easy updates and no second repository | a free Cloudflare account, Node.js |
| [C. Your own computer](#c-your-own-computer) | you already have a server | Docker, a domain |

You can also [let an AI agent do it](ServerForAgents.md).

## A. Button

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/umanamente/tell-the-modder/tree/main/Server)

1. Click the button and sign in to Cloudflare and GitHub.
2. Enter your reports repository as `REPOSITORY`, for example `owner/my-mod-reports`, and the token as `GITHUB_TOKEN`. Leave the rest as it is.
3. Wait for the end and open the address of the server. The page says that it is ready, or which step is missing.

Cloudflare puts a copy of the server code into your GitHub account. It is a second repository, not the one with the reports. You need not touch it.

## B. One command

1. Install [Node.js](https://nodejs.org), version 22.13 or newer.
2. [Download this repository](https://github.com/umanamente/tell-the-modder/archive/refs/heads/main.zip), unpack it and open a terminal in its folder `Server`.
3. Run:

   ```
   node setup.mjs
   ```

The script asks for the repository and the token, opens Cloudflare in the browser for the sign-in, and does the rest.

## C. Your own computer

The computer must always be on, with ports 80 and 443 open, and a domain must point to it. The game sends reports only to `https` addresses.

1. [Download this repository](https://github.com/umanamente/tell-the-modder/archive/refs/heads/main.zip) and unpack it.
2. In the folder `Server`, copy `.env.example` to `.env` and fill it in:

   ```
   GITHUB_TOKEN=github_pat_...
   REPOSITORY=owner/my-mod-reports
   DOMAIN=reports.example.com
   ```
3. Run in that folder:

   ```
   docker compose up -d
   ```
4. Open `https://reports.example.com`. The page says that the server is ready, or which step is missing.

Caddy, a small web server, starts together with the report server and gets the certificate itself. If you already have a web server, run `docker compose up -d server` and forward your domain to `127.0.0.1:8787`. Your web server must add the header `X-Forwarded-For`, otherwise all players share one daily limit.

Without Docker, `npm start` in the folder `Server` does the same as `docker compose up -d server`. It needs only Node.js and keeps the reports in the folder `data`.

## Connect your mod

The page of the server shows one line. Put it into `About/TellTheModder.xml` of your mod:

```xml
<TellTheModder>
  <server>https://reports.example.com</server>
</TellTheModder>
```

In your reports repository there is now an issue "The report server is connected". Start the game and send yourself a report to see the rest. More lines for the file are in [Connect your mod](Connect.md).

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

| Setting | Without it | Meaning |
|---|---|---|
| `PER_SENDER_DAILY` | 5 | Reports from one player in a day |
| `TOTAL_DAILY` | 200 | Reports in a day |
| `ARCHIVE_BYTES` | 10485760 | Largest file of a report. The game leaves out the save if the file would be larger |
| `ARCHIVE_DAYS` | 90 | Days until the files of a report are deleted |

After the button, add them as variables in the settings of the Worker on Cloudflare. In the other two ways write them into `.env` and run the command again.

The free storage of Cloudflare holds 1 GB, about a hundred reports of the largest size. When it is full, reports still arrive, but without files.

If the server refuses reports, the game says so before the player sends anything and offers GitHub or Steam.

## Update

A server never has to be updated: the mod works with every version of it. When a new version has something for you, the server opens an issue in your reports repository. It looks once a day at a file of our repository on GitHub and sends nothing about you or your players.

[Download this repository](https://github.com/umanamente/tell-the-modder/archive/refs/heads/main.zip) again. Reports, settings and the token stay.

- **Cloudflare:** run `node setup.mjs --update` in the folder `Server`. This also works after the button if you kept the name `tell-the-modder`.
- **Your own computer:** replace the folder `Server` but keep `.env`, then run `docker compose up -d --build`. The reports are in the Docker volume `reports`.

## Your duties

Reports hold data of players: what they wrote, their log and mod list, a screenshot, and if they agree a save, a Steam profile and an address for the answer. You decide who sees them and how long they stay. Keep the repository private, and delete a report when its player asks for that.

The server never stores the network address of a player. It keeps a hash for the daily limit, which changes every day and is removed after two days.

The token expires after a year at most. Two weeks before that day the server opens an issue to remind you.

## Replace the token

Create a new token as above. After the button, put it into the settings of the Worker on Cloudflare as `GITHUB_TOKEN`. In the other two ways run the command from the setup again with the new token.
