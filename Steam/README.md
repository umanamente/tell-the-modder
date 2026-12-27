# Workshop page

| File | Contents |
|---|---|
| `texts/english.json` | The source. Change the text here |
| `texts/<language>.json` | The translations. Languages use Steam's own names |
| `template.bbcode` | Order, headings and lists, the same for all languages |
| `languages.json` | Languages of Steam, their numbers there, and the folder of the mod's translation, if it has one |
| `1-click.jpg` … `4-anymod.jpg` | The pictures of the page |

## Change the text

1. Edit `texts/english.json`.
2. Push to `develop`. The workflow "Steam texts" translates only the changed texts and saves them there. It needs the secret `CLAUDE_CODE_OAUTH_TOKEN`, which `claude setup-token` prints.

`node Tools/steam.mjs --translate` does the same on a computer with Claude Code. You can also correct a translation by hand: it stays until its English text changes. If you translate a changed text yourself, run `node Tools/steam.mjs --accept german`.

In `from`, each translation keeps a mark of the English text it was made from. That is how the program finds old translations.

`{report}` is the name of the button in the game, taken from the mod's own translation. The program fills in the other names in braces too.

## Copy to Steam

`node Tools/steam.mjs` checks the texts and writes `Site/steam/index.html`. Open it, or the same page at `/steam/` of the home page. It copies each text and opens the right form on Steam. You paste and save, because Steam does not allow programs to fill in this form.

After the first upload, write the number of the Workshop item into `item` in `Tools/steam.mjs`.
