# Protocol of the report server

For authors who write their own server, or connect another tracker to ours. Everybody else needs only [Run your report server](Server.md).

The game talks to the address in `<server>` of `About/TellTheModder.xml`. Any server that answers these requests works, in any language and at any place.

## Rules for changes

Steam updates the mod for all players by itself. Authors update their servers late or never. So:

1. **Paths, fields and their meaning never change.** `/v1` and `"schema": 1` stay as long as the mod exists. New things are only added.
2. **Both sides ignore what they do not know:** fields, states and lines of the file.
3. **The mod must work with the first version of the server.** It uses something newer only if `GET /v1/health` names it, and has a fallback.
4. **A server never refuses a report because of an unknown field.** The mod puts new facts into `more`, which every server shows.
5. **The same holds for `About/TellTheModder.xml`:** no line changes its meaning or becomes required.

`Server/test/compatibility.test.js` and `Tests/ReportStatusTests.cs` hold what published versions send and read. Their old cases are never edited.

## Requests

All addresses must use `https`. Errors are a status code; the game shows a text of its own.

### GET /v1/health

The game asks this when the player opens the window. Without this answer the button for sending stays off.

| Field | Meaning |
|---|---|
| `accepts` | `true` if a report of this player would be taken now |
| `archiveBytes` | Largest file. Without it the game sends at most 10485760 bytes |
| `version` | Version of our server, for people |

### POST /v1/reports

JSON, at most 128 KB. Texts can be empty, but `text` or `firstError` is filled.

| Field | Meaning |
|---|---|
| `schema` | Always `1` |
| `key` | Secret of this report, a GUID in lower case, made by the game. It opens the answers |
| `text` | What the player wrote |
| `contact`, `steam` | Address for the answer and Steam profile, only if the player gave them |
| `mod`, `modVersion` | Package id and version of the mod |
| `gameVersion`, `system`, `language`, `selected` | Facts about the game |
| `firstError` | First error of the mod in the log |
| `fingerprint` | Up to 64 hexadecimal digits, equal for equal errors |
| `summary` | More about the game, up to 20000 characters |
| `more` | Optional list of up to 5 objects `{"title", "text"}` with other facts. No version of the mod sends it yet |

Answer `201` with `{"id": 12, "uploadKey": "..."}`. `id` is a whole number that the player sees. `429` means that the limit of today is reached.

### PUT /v1/reports/{id}/archive

The zip file with the header `x-upload-key`. The game tries twice. If both fail, the player learns that only the text arrived. Names in the zip can be added later.

### GET /v1/statuses

One public file for all players, asked at the start of the game by players who sent a report. `404` means that there is none yet. The author can publish a copy elsewhere and name it in `<statuses>`.

```json
{
  "schema": 1,
  "issues": [{ "issue": 7, "state": "fixed", "version": "1.3.0" }],
  "reports": { "<name>": { "issue": 7, "replies": "<encrypted>" } }
}
```

- `issue` is a number or a text. It only connects the two lists.
- `state` is `received`, `accepted`, `question`, `fixed`, `declined` or `duplicate`. The game shows nothing for a state that it does not know.
- `<name>` is the first 16 bytes of SHA-256 of `name:` + key, in lower case hexadecimal digits.
- `replies` is Base64 of 12 bytes nonce, the encrypted text and 16 bytes tag. The method is AES-256-GCM, the secret is SHA-256 of `text:` + key. The text is `[{"id": 501, "text": "..."}]`. `id` is a whole number that grows with each answer.

### POST /v1/reports/{id}/messages

Answer of the player as plain text, up to 4000 characters, with the report's key in the header `x-reply-key`. The game asks only for a status of success.

## Change a part of our server

`Server/core` knows neither the hosting nor the tracker. `createRelay` takes both as objects:

| Part | Ours | Members |
|---|---|---|
| `reports` | `core/sql.js`, for SQLite and Cloudflare D1 | See `test/memory.js`, the smallest complete example |
| `files` | `cloudflare/storage.js`, `node/storage.js` | `put(id, stream, days)`, `get(id)` |
| `tracker` | `core/github.js`, issues of GitHub | See below |

A tracker is the place where you read reports, for example GitLab or a forum:

| Member | Meaning |
|---|---|
| `place`, `welcome`, `renew` | Name of the place, the first text in it, and how to renew the access |
| `check()` | `{ problem, expires }`: what keeps reports from arriving, or `null` |
| `open(title, body)` | Makes an issue and returns its number. An error can carry `problem` |
| `comment(issue, body)` | Adds a comment |
| `issues(since)` | List of `{ issue, state, version }` that changed since a day |
| `comments(since)` | List of `{ id, issue, body }` since a day |

Add a new storage to the list in `test/storage.test.js`. The test "another tracker needs no GitHub" shows a complete tracker.
