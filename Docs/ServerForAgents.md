# Set up the report server with an AI agent

**For the author:** give this to your agent, for example Claude Code or Codex, in the folder of your mod.

```
Set up the Tell the Modder report server for this mod.
Follow https://raw.githubusercontent.com/umanamente/tell-the-modder/main/Docs/ServerForAgents.md
```

You will do three things yourself: create a GitHub token, write it into a file, and sign in to Cloudflare. Never paste the token into the chat.

**The rest is for the agent.**

## Goal

A server that turns reports from players into issues of a private GitHub repository, and its address in `About/TellTheModder.xml` of the mod. You are done when all checks at the end pass.

## Rules

- Never ask for the token or a password in the chat, never print `.env`, never commit it.
- The author signs in, creates accounts and accepts terms. You do not.
- The repository for the reports must be private. It holds personal data of players.
- Do not publish the mod. Show the author the changed file.
- Do not use `wrangler deploy --temporary`. Such a server disappears after an hour.

## Choose

Ask one question if the author has not said it: Cloudflare (free, no computer needed, the usual choice) or their own computer with Docker and a domain.

## Steps for both

1. Check `node --version`. Cloudflare needs 22.13 or newer. Docker needs no Node.js.
2. Get the code outside the folder of the mod, so it is not published with the mod:
   `git clone --depth 1 https://github.com/umanamente/tell-the-modder`
   Work in `tell-the-modder/Server`.
3. Find or create the private repository. With a signed-in GitHub CLI, after the author agrees to the name: `gh repo create OWNER/my-mod-reports --private`. Otherwise send the author to https://github.com/new?name=my-mod-reports&visibility=private
4. Copy `.env.example` to `.env`. Add the line `REPOSITORY=OWNER/my-mod-reports`.
5. Ask the author to do this, then wait:
   - Open https://github.com/settings/personal-access-tokens/new?name=Tell+the+Modder&expires_in=366&issues=write
   - Under "Repository access" choose "Only select repositories" and pick the repository.
   - Create the token and write it into `Server/.env` after `GITHUB_TOKEN=`. Give the full path of the file.

## Cloudflare

1. Tell the author that the browser will open Cloudflare for the sign-in, then run `node setup.mjs`. It asks nothing when `.env` is complete. Allow it 10 minutes.
2. It ends with exit code 0 and the line `<server>https://...</server>`. It can be run again after any error.

| Message | What to do |
|---|---|
| `Write ... into the file .env` | The value is missing in `.env` |
| `GitHub refuses ...`, `GITHUB_TOKEN gives no access ...` | The author checks the token and its repository |
| More than one account | Ask which one, set the environment variable `CLOUDFLARE_ACCOUNT_ID` |
| A `workers.dev` subdomain is needed | The author opens Workers & Pages on https://dash.cloudflare.com once and chooses a name |
| The browser cannot reach this computer | Run `npx wrangler@4 login --device --browser=false`, give the author the address and the code, then run the script again |

3. Afterwards suggest removing the token from `.env`. Cloudflare keeps its own copy. `node setup.mjs --update` sends new code without it.

## Own computer

1. The domain must point to the computer, with ports 80 and 443 open. Add `DOMAIN=reports.example.com` to `.env`, without `https://`.
2. If ports 80 and 443 are free: `docker compose up -d`. If a web server already uses them: `docker compose up -d server`, then forward the domain to `127.0.0.1:8787` in that web server and set `X-Forwarded-For`.
3. Read errors with `docker compose logs`. Here the token must stay in `.env`.

## Connect the mod

Write the address into `About/TellTheModder.xml`. Keep other lines if the file exists. All lines are explained in [Connect.md](Connect.md).

```xml
<TellTheModder>
  <server>https://ADDRESS</server>
</TellTheModder>
```

## Check

1. `GET https://ADDRESS/v1/health` returns `{"ok":true,"accepts":true}`. With `"accepts":false`, `GET https://ADDRESS/` names the missing step. After a change wait one minute.
2. The repository has the issue "The report server is connected".
3. A test report arrives. It must return status 201 and create an issue:

   ```
   curl -X POST https://ADDRESS/v1/reports -H "content-type: application/json" -d "{\"schema\":1,\"key\":\"00000000-0000-4000-8000-000000000000\",\"text\":\"Test report\"}"
   ```

Then tell the author the address, where the reports arrive, that `/reply text` in an issue answers the player, and that the server reminds them before the token expires. The rest is in [Server.md](Server.md).
