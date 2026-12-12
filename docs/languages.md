# Game languages and dictionaries

The backend matches the locale codes sent by the frontend. The supported game
languages are `en_GB`, `nl_NL`, and `hu_HU`. The registry in
`src/languages/index.js` defines the supported locales, tile sets, word rules,
and bot indexes. Hungarian is the default when a room supplies no locale.

## What happens during play

1. A room uses `createTileBag(locale)` to turn the language’s tile distribution
   into its own mutable bag. `src/languages/tiles.js` is the source for tile
   counts, point values, and the alphabet.
2. Human turns pass each new word and its tile count to `validateWords` in
   `src/languages/hunspell.js`. It invokes the Hunspell executable with the
   locale’s `dictionary.aff` and `dictionary.dic`, then applies any additional
   game rules from the registry. In Hungarian, a word made from exactly two
   tiles must contain a vowel. Tile count matters because `GY`, for example,
   can occupy one square.
3. The first bot turn for a locale loads its index into memory through
   `getBotLexicon(locale)`. Later rooms reuse it within the process. The bot
   can check a spelling or traverse the index a tile at a time. Both formats
   expose `root`, `advance`, `isTerminalState`, and `isValidWord`. Hungarian’s
   registry entry also carries its existing prefix-search and move-ranking
   settings.

Hunspell and the bot index serve different purposes. Hunspell accepts or
rejects an already spelled word. The index lets the bot search for playable
words by extending only prefixes it can form on the board with its rack.

## Files by locale

Every language’s data lives under `data/lexicons/<locale>/`. The files were
relocated without changing their contents.

| Locale | Player validation | Bot search |
| --- | --- | --- |
| `en_GB` | `dictionary.aff` and `dictionary.dic` | `bot-index.json` built from `wordlist.txt` |
| `nl_NL` | `dictionary.aff` and `dictionary.dic` | `bot-index.json` built from `wordlist.txt` |
| `hu_HU` | `dictionary.aff` and `dictionary.dic` | `bot-index.bin.gz` built from the Hunspell pair |
| `en_US` | Bundled Hunspell pair | Spelling tools only |

The old `dawg-cache.json` was the English index and `dawg-cache-nl.json` was the
Dutch index. Both are now named `bot-index.json` inside their respective locale
folders. They store a prefix tree with a terminal marker on each complete word.
Hungarian’s old `bot/hungarian-lexicon.bin.gz` is now `hu_HU/bot-index.bin.gz`.
It stores a compressed binary directed acyclic word graph that shares repeated
endings between words. The Hunspell pairs moved from `hunspell_dictionaries/`
to their corresponding locale folders.

English and Dutch keep their original, broader `source-wordlist.txt` files for
dictionary maintenance. English also keeps the old `filtered_wordlist.txt`
under `sample-wordlist.txt`. Runtime search uses the built index and can
construct an in-memory tree from the curated `wordlist.txt` if its JSON index
is missing.

## Rebuild or update vocabulary

For English or Dutch, update the uppercase list in the locale’s
`wordlist.txt`, then rebuild that locale’s JSON index.

```sh
node scripts/build-word-index.js en_GB
node scripts/build-word-index.js nl_NL
```

To check a candidate list against one of the Hunspell dictionaries, run the
filter with a new output file. It skips candidates containing spaces or
hyphens. Review and uppercase the results before using them in
`wordlist.txt`.

```sh
node scripts/filter-wordlist.js nl_NL data/lexicons/nl_NL/source-wordlist.txt nl_NL-candidates.txt
```

For Hungarian, install the Hunspell CLI and run `npm run build:hu-lexicon`.
`scripts/expand-hungarian.js` reads the affix rules and dictionary entries,
generates candidate spellings, and checks them with Hunspell. It includes
playable base entries up to 15 tiles, single-affix forms up to 10 tiles,
and stacked-affix forms up to seven tiles. Those bounds omit some longer
inflections and productive compounds from bot search. The committed index
contains 5,999,758 spellings. `scripts/build-hungarian-index.js` encodes them as
the gzip-compressed binary graph.

The Hungarian source dictionaries come from Magyar Ispell 1.8.1 by László
Németh and Ferenc Godó.
[Magyar Ispell source](https://github.com/laszlonemeth/magyarispell)
[Mozilla Public License 2.0](https://www.mozilla.org/en-US/MPL/2.0/).

Restart a running server after changing an index so the process reloads it
when the next bot game needs it.

## Add or remove a game language

1. Define the locale’s tile distribution in `src/languages/tiles.js`.
2. Add the language to `src/languages/index.js`. Most locales can use the
   standard JSON index and the default word rules. Add a word rule or a
   different index loader in the locale definition if the language needs one.
3. Put the Hunspell pair and the bot’s word list or binary index in the
   new data directory. Build the JSON index with the same command used for
   English and Dutch.
4. Update the locale choices and display names in the sibling
   `scrabble-game` frontend. Exercise a human turn and a bot turn in the new
   locale.

To remove a game language, remove its registry definition and frontend
choice. Reassign the default in the registry if you remove `hu_HU`.
