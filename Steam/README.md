# Workshop page

| File | Contents |
|---|---|
| `texts/english.json` | The source. Change the text here |
| `texts/<language>.json` | The translations. Languages use Steam's own names |
| `template.bbcode` | Order, headings and lists, the same for all languages |
| `languages.json` | Languages of Steam, their numbers there, and the folder of the mod's translation, if it has one |
| `1-overview.jpg` … `5-anymod.jpg` | The pictures at the top of the page, in this order. They have no words of their own, because Steam shows the same ones in all languages |

## Change the text

1. Edit `texts/english.json`.
2. Push to `develop`. The workflow "Steam texts" translates only the changed texts and saves them there. For another branch start it by hand on GitHub and choose the branch. It needs the secret `CLAUDE_CODE_OAUTH_TOKEN`, which `claude setup-token` prints.

`node Tools/steam.mjs --translate` does the same on a computer with Claude Code. You can also correct a translation by hand: it stays until its English text changes. If you translate a changed text yourself, run `node Tools/steam.mjs --accept german`.

In `from`, each translation keeps a mark of the English text it was made from. That is how the program finds old translations.

`{report}` is the name of the button in the game, taken from the mod's own translation. The program fills in the other names in braces too.

## The picture in the description

`Tools/pictures/draw.mjs` draws it in every language. The captions are the texts `picture.…`, the words in the drawn windows come from the mod's own translation. Steam shows pictures at most 630 pixels wide, so it is drawn for that width.

```
npm ci --prefix Tools/pictures
node Tools/pictures/draw.mjs
```

The program stops if a caption does not fit or a font lacks a letter. The home page publishes the pictures at `/steam/<language>.svg`, and the texts link to them there. Merge into `main` before you paste new texts, or Steam shows an empty place.

## The way of a report

`Tools/pictures/journey.mjs` draws the way of a report from the player to the author in every language, from the texts `journey.…`. The home page publishes it at `/journey/<language>.svg`, and the guides show the English one. The signs of the services come from [Simple Icons](https://simpleicons.org).

## Copy to Steam

`node Tools/steam.mjs` checks the texts and writes `Site/steam/index.html`. Open it, or the same page at `/steam/` of the home page. It copies each text and opens the right form on Steam. You paste and save, because Steam does not allow programs to fill in this form.
