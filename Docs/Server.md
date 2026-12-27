# Run your report server

If you already have n8n or something similar, a [webhook](Connect.md#send-reports-to-a-webhook) is enough and needs no server.

With a server of your own, players send a report with one button and read your answer in the game. The server brings each report to you: as an issue in your private GitHub repository, or as a message in Telegram, Discord or your mailbox. It runs on the free plan of Cloudflare, without a payment card, or on a computer of your own. One server can serve all your mods.

![The way of a report from the player to the author and back](https://umanamente.github.io/tell-the-modder/journey/english.svg)

## Choose where reports arrive

| Channel | You get | You need |
|---|---|---|
| [GitHub](#github) | an issue for every problem | a GitHub account |
| [Telegram](#telegram) | a message from your own bot | Telegram |
| [Discord](#discord) | a message in a private channel | a Discord server of your own |
| [E-mail](#e-mail) | a letter | a mailbox that lets programs send |
| [Webhook](#webhook) | JSON for a program of your own | that program |

Take one or several. GitHub is best for many reports, because you can sort them, discuss them and work on them together. The other channels work beside it or alone.

Without GitHub the server keeps the reports itself. Every message has a button or a link "Open and answer" to a page of your server, where you read the whole report and the talk with the player, answer and set the state. "All reports" leads to a table of all reports, open and closed. It is also in the first message of the server, and a chat that gets only the reports of chosen mods does not have it. Who has such a link can do the same, so do not pass it on.

Then [set up the server](#set-up-the-server). It asks for the values from here.

### GitHub

1. [Create a private GitHub repository](https://github.com/new?name=my-mod-reports&visibility=private) for the reports. It stays empty, you put no code there.
2. [Create a GitHub token](https://github.com/settings/personal-access-tokens/new?name=Tell+the+Modder&expires_in=366&issues=write). Under "Repository access" choose "Only select repositories" and pick that repository. The permission "Issues: read and write" is already filled in. Copy the token.

These are `REPOSITORY` and `GITHUB_TOKEN`.

### Telegram

1. Write `/newbot` to [@BotFather](https://t.me/BotFather) and follow it. At the end it gives you a token. This is `TELEGRAM_TOKEN`.
2. Write any message to your new bot, or add the bot to a private group and write `/start` there. The bot answers with the number of the chat. This is `TELEGRAM_CHAT`. The bot can answer only after the server has the token, so leave `TELEGRAM_CHAT` empty at first. `node setup.mjs` waits for your message. Otherwise open the page of the server after the message.

### Discord

Open the settings of a private channel, then Integrations, Webhooks, New Webhook, Copy Webhook URL. This is `DISCORD_WEBHOOK`. In a forum channel every report becomes a post. The server cannot see who reads the channel, so check that yourself.

### E-mail

- `MAIL_SERVER` is the server and the sign-in in one line: `smtps://name:password@host`. Write `@` in the name as `%40`. For Gmail create an [app password](https://myaccount.google.com/apppasswords) and write `smtps://name%40gmail.com:password@smtp.gmail.com`.
- `MAIL_TO` is the address that gets the letters.
- `MAIL_FROM` is only needed if the name of the mailbox is not a mail address.

### Webhook

`WEBHOOK_URL` is an `https` address that takes the reports as JSON. `WEBHOOK_SECRET` can sign them. The fields are in the [protocol](Protocol.md#webhook). For anything else you can [add a channel](Protocol.md#add-a-channel) in one file.

### Several chats, and a chat for each mod

You can have up to nine places of each kind. Write the same settings again with `_2`, `_3` and so on up to `_9` at the end. A token, a mail server or a secret that you do not repeat is taken from the first place.

`TELEGRAM_MODS`, `DISCORD_MODS`, `MAIL_MODS` and `WEBHOOK_MODS` choose the mods for a place, by the `packageId` from their `About.xml`. Here two mods go to two chats, and Discord gets the reports of all mods:

```
TELEGRAM_TOKEN=123456:ABC-DEF
TELEGRAM_CHAT=111111111
TELEGRAM_MODS=author.farm
TELEGRAM_CHAT_2=222222222
TELEGRAM_MODS_2=author.rail, author.mill
DISCORD_WEBHOOK=https://discord.com/api/webhooks/...
```

- A place without a list gets the reports of all mods. A report that fits no place goes to every place, so none is lost.
- To learn the number of a second chat, fill in only `TELEGRAM_MODS_2` first, then write to the bot in that chat and open the page of the server.
- GitHub is one repository for all mods. Every issue names its mod.

## Set up the server

| Way | Good for you if | You need |
|---|---|---|
| [A. Button](#a-button) | you use GitHub and want to do everything in the browser | a free Cloudflare account |
| [B. One command](#b-one-command) | you want easy updates and no second repository | a free Cloudflare account, Node.js |
| [C. Your own computer](#c-your-own-computer) | you already have a server | Docker, a domain |

You can also [let an AI agent do it](ServerForAgents.md).

## A. Button

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/umanamente/tell-the-modder/tree/main/Server)

1. Click the button and sign in to Cloudflare and GitHub.
2. Enter your reports repository as `REPOSITORY`, for example `owner/my-mod-reports`, and the token as `GITHUB_TOKEN`. Leave the rest as it is. For more channels add their values later as secrets in the settings of the Worker.
3. Wait for the end and open the address of the server. The page says that it is ready, or which step is missing.

Cloudflare puts a copy of the server code into your GitHub account. It is a second repository, not the one with the reports. You need not touch it.

## B. One command

1. Install [Node.js](https://nodejs.org), version 22.13 or newer.
2. [Download this repository](https://github.com/umanamente/tell-the-modder/archive/refs/heads/main.zip), unpack it and open a terminal in its folder `Server`.
3. Run:

   ```
   node setup.mjs
   ```

The script asks where reports should arrive, checks the values, opens Cloudflare in the browser for the sign-in, and does the rest.

## C. Your own computer

The computer must always be on, with ports 80 and 443 open, and a domain must point to it. The game sends reports only to `https` addresses.

1. Put two files of our folder `Server` into a new folder: [compose.yaml](https://raw.githubusercontent.com/umanamente/tell-the-modder/main/Server/compose.yaml) and [.env.example](https://raw.githubusercontent.com/umanamente/tell-the-modder/main/Server/.env.example).
2. Rename `.env.example` to `.env`. Fill in `DOMAIN` and the values of your channels, for example:

   ```
   DOMAIN=reports.example.com
   GITHUB_TOKEN=github_pat_...
   REPOSITORY=owner/my-mod-reports
   ```
3. Run in that folder:

   ```
   docker compose up -d
   ```
4. Open `https://reports.example.com`. The page says that the server is ready, or which step is missing.

Docker downloads the ready image `ghcr.io/umanamente/tell-the-modder-server`, for ordinary computers and for ARM, for example a Raspberry Pi. Caddy, a small web server, starts together with the report server and gets the certificate itself. If you already have a web server, run `docker compose up -d server` and forward your domain to `127.0.0.1:8787`. Your web server must add the header `X-Forwarded-For`, otherwise all players share one daily limit.

Without Docker, [download this repository](https://github.com/umanamente/tell-the-modder/archive/refs/heads/main.zip). `npm start` in the folder `Server` does the same as `docker compose up -d server`. It needs only Node.js and keeps the reports in the folder `data`.

## Connect your mod

The page of the server shows one line. Put it into `About/TellTheModder.xml` of your mod:

```xml
<TellTheModder>
  <server>https://reports.example.com</server>
</TellTheModder>
```

Every channel has now shown "The report server is connected". Start the game and send yourself a report to see the rest. More lines for the file are in [Connect your mod](Connect.md).

## Answer a player

Without GitHub use the page behind "Open and answer". With GitHub it goes like this.

Write a comment in the issue. Players see only comments that start with `/reply`, at a start of the game one or two hours later.

- `/reply Fixed in the next version` goes to every player whose report is in the issue.
- `/reply 12 Which field was it?` goes only to the player of report 12. The player can answer, and the answer appears in the issue.

Reports with the same error become comments of one issue. The other channels hear of such an error again only at the reports 2, 5, 10, 25, 100 and 1000.

## States

Players see the state of their report. Without GitHub you choose it on the page. With GitHub it follows from the issue:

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
| `ARCHIVE_BYTES` | 10485760 | Largest file of a report. Version 1.0 of the mod leaves out the save if the file would be larger, later versions send a link to the save instead |
| `ARCHIVE_DAYS` | 90 | Days until the files of a report are deleted |

After the button, add them as variables in the settings of the Worker on Cloudflare. In the other two ways write them into `.env` and run the command again.

The free storage of Cloudflare holds 1 GB, about a hundred reports of the largest size. When it is full, reports still arrive, but without files.

A message that a channel does not take is sent again every hour for a week. The report itself waits in the tracker.

If the server refuses reports, the game says so before the player sends anything and offers GitHub or Steam.

## Update

A server never has to be updated: the mod works with every version of it. When a new version has something for you, the server tells you through your channels. It looks once a day at a file of our repository on GitHub and sends nothing about you or your players.

Reports and settings stay.

- **Cloudflare:** [download this repository](https://github.com/umanamente/tell-the-modder/archive/refs/heads/main.zip) again and run `node setup.mjs --update` in the folder `Server`. This also works after the button if you kept the name `tell-the-modder`.
- **Your own computer:** run `docker compose pull`, then `docker compose up -d`. The reports are in the Docker volume `reports`.

## Your duties

Reports hold data of players: what they wrote, their log and mod list, a screenshot, and if they agree a save, a Steam profile and an address for the answer. You decide who sees them and how long they stay. Keep the repository, the chat or the channel private, and delete a report when its player asks for that. Telegram, Discord and your mail provider keep the messages on their computers.

Without GitHub the server deletes the texts of a problem a year after its last change.

The server never stores the network address of a player. It keeps a hash for the daily limit, which changes every day and is removed after two days.

The GitHub token expires after a year at most. Two weeks before that day the server reminds you.

## Change a token or a channel

- **Cloudflare:** change the secrets in the settings of the Worker, or run `node setup.mjs` again. The secrets of a channel that you no longer want stay there until you delete them.
- **Your own computer:** change `.env` and run `docker compose up -d`.

After a change of the repository, or from GitHub to the pages of the server, new reports start in the new place. Players no longer see answers from the old one.
