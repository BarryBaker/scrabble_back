const { lexiconAsset } = require("./assets");
const { loadBinaryLexicon } = require("./binary-lexicon");
const { isAllowedHungarianWord } = require("./hungarian-word-rules");
const { loadJsonLexicon } = require("./json-lexicon");
const tiles = require("./tiles");

const DEFAULT_LANGUAGE = "hu_HU";

function defineLanguage(code, options = {}) {
  const letters = tiles[code];
  const alphabet = letters.map(({ letter }) => letter).filter(Boolean);
  const bot = {
    reuseLeftPrefixes: false,
    scoreCrossWords: false,
    rankBingos: false,
    indexPath: lexiconAsset(code, "bot-index.json"),
    wordlistPath: lexiconAsset(code, "wordlist.txt"),
    load: loadJsonLexicon,
    ...options.bot,
  };

  return {
    code,
    letters,
    alphabet,
    isAllowedWord: options.isAllowedWord ?? (() => true),
    bot,
  };
}

const definitions = [
  defineLanguage("en_GB"),
  defineLanguage("nl_NL"),
  defineLanguage("hu_HU", {
    isAllowedWord: isAllowedHungarianWord,
    bot: {
      reuseLeftPrefixes: true,
      scoreCrossWords: true,
      rankBingos: true,
      indexPath: lexiconAsset("hu_HU", "bot-index.bin.gz"),
      wordlistPath: null,
      load: ({ indexPath }) => loadBinaryLexicon(indexPath),
    },
  }),
];
const languages = new Map(definitions.map((language) => [language.code, language]));
const botLexicons = new Map();

function hasLanguage(code) {
  return languages.has(code);
}

function getLanguage(code) {
  const language = languages.get(code);
  if (!language) throw new RangeError(`Unsupported game language: ${code}`);
  return language;
}

function getBotLexicon(code) {
  if (!botLexicons.has(code)) {
    const { bot } = getLanguage(code);
    botLexicons.set(code, bot.load(bot));
  }
  return botLexicons.get(code);
}

function createTileBag(code) {
  const bag = [];
  for (const { letter, points, count } of getLanguage(code).letters) {
    for (let index = 0; index < count; index++) {
      bag.push({
        id: bag.length + 1,
        letter,
        points,
        place: "bag",
        confirmed: false,
        isWild: letter === "",
      });
    }
  }
  return bag;
}

module.exports = { DEFAULT_LANGUAGE, hasLanguage, getLanguage, getBotLexicon, createTileBag };
