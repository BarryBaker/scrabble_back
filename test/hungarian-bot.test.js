const assert = require("node:assert/strict");
const test = require("node:test");
const Game = require("../game");
const { bot_turn, letters_to_string } = require("../bot/bot");
const { extend_left } = require("../bot/extend_left");
const { createTileSearch } = require("../bot/tile-search");
const { getHungarianLexicon } = require("../bot/hungarian-lexicon");
const { alphabet_hu_HU, letters_hu_HU } = require("../letters");
const { gather_words } = require("../websocket/turnUtils");
const { turn } = require("../websocket/turn");
const { checkWordWithHunspell, validateWords } = require("../hunspell");

const botName = "Mr. Scrabble";
const pointsByLetter = new Map(letters_hu_HU.map(({ letter, points }) => [letter, points]));
const verticalDob = [
  ["D", 7, 7],
  ["O", 8, 7],
  ["B", 9, 7],
];
const crossingBoard = [
  ...verticalDob,
  ["O", 7, 8],
  ["B", 7, 9],
  ["A", 9, 8],
  ["B", 9, 9],
];

function makeGame(rack, board = [], bag = ["A"]) {
  const game = new Game(1, "Hungarian solo game", 2, "hu_HU", "hard");
  game.players = [
    { name: botName, score: 0, surrendered: false },
    { name: "Player", score: 0, surrendered: false },
  ];
  game.playerInTurn = botName;

  let nextId = 1;
  function makeTile(letter, place, confirmed = false) {
    return {
      id: nextId++,
      letter,
      points: pointsByLetter.get(letter),
      place,
      confirmed,
      isWild: letter === "",
    };
  }

  game.allLetters = [
    ...board.map(([letter, row, col, confirmed = true]) =>
      makeTile(letter, `board-${row}-${col}`, confirmed),
    ),
    ...rack.map((letter) => makeTile(letter, `player-${botName}`)),
    ...bag.map((letter) => makeTile(letter, "bag")),
  ];
  return game;
}

test("Hungarian turn validation rejects consonant pairs accepted by Hunspell", async () => {
  assert.equal(await checkWordWithHunspell("cg", "hu_HU"), true);
  assert.equal(await checkWordWithHunspell("lm", "hu_HU"), true);
  assert.deepEqual(
    await validateWords(["CG", "LM", "ŐZ", "SZÓ"], "hu_HU"),
    ["ŐZ", "SZÓ"],
  );
  assert.deepEqual(await validateWords(["SH"], "en_GB", [2]), ["SH"]);
  assert.deepEqual(await validateWords(["TV"], "nl_NL", [2]), ["TV"]);
});

test("the Hungarian index retains spellings that can be played with three tiles", () => {
  const lexicon = getHungarianLexicon();
  assert.equal(lexicon.isValidWord("CG"), false);
  assert.equal(lexicon.isValidWord("LM"), false);
  assert.equal(lexicon.isValidWord("DZS"), true);

  const twoTiles = makeGame(["D", "ZS"]);
  assert.equal(bot_turn(twoTiles), undefined);
  assert.deepEqual(twoTiles.lastPacked, []);

  const threeTiles = makeGame(["D", "Z", "S"]);
  const moves = bot_turn(threeTiles);
  assert.ok(moves.some((word) => letters_to_string(word) === "DZS"));
});

test("the Hungarian bot rejects an otherwise valid word that makes a consonant-pair cross", () => {
  const game = makeGame(["SZ"], [["T", 6, 8], ["A", 7, 7]]);

  const moves = bot_turn(game);
  // The horizontal ASZ would also make T + SZ. The vertical ASZ is legal.
  assert.ok(moves.every((word) => word.every(({ place }) => place !== "board-7-8")));
  assert.deepEqual(game.lastPacked.map(({ place }) => place), ["board-8-7"]);
});

test("a live Hungarian turn counts a digraph as one tile", { timeout: 3000 }, async () => {
  const game = makeGame([], [["D", 7, 7, false], ["ZS", 7, 8, false]]);
  const player = game.players[1];
  game.playerInTurn = player.name;
  await new Promise((resolve) => {
    const packBackLetters = game.packBackLetters.bind(game);
    game.packBackLetters = (playerName) => {
      packBackLetters(playerName);
      resolve();
    };
    turn(game, player);
  });

  assert.equal(player.score, 0);
  assert.equal(game.playerInTurn, player.name);
  const rack = game.allLetters.filter(({ place }) => place === "player-Player");
  assert.deepEqual(rack.map(({ letter }) => letter), ["D", "ZS"]);
});

test("plays a Hungarian digraph as one tile in an opening word", () => {
  const game = makeGame(["GY", "Ű", "R"]);

  bot_turn(game);

  assert.deepEqual(game.lastPacked.map(({ letter, place }) => [letter, place]), [
    ["GY", "board-7-7"],
    ["Ű", "board-7-8"],
    ["R", "board-7-9"],
  ]);
  assert.equal(game.players[0].score, 24);
  assert.equal(game.playerInTurn, "Player");
});

test("keeps distinct tile placements for the same Hungarian spelling", () => {
  const game = makeGame(["SZ", "S", "Z", "Ó"]);

  const candidates = bot_turn(game);
  const spellings = candidates
    .filter((word) => letters_to_string(word) === "SZÓ")
    .map((word) => word.map(({ letter }) => letter).join(" "));

  assert.deepEqual(spellings.sort(), ["S Z Ó", "SZ Ó"]);
});

test("searches inflected forms and awards a seven-tile bonus", () => {
  const game = makeGame(["F", "A", "L", "A", "K", "A", "T"]);

  const candidates = bot_turn(game);

  assert.ok(candidates.some((word) => letters_to_string(word) === "FALAKAT"));
  assert.equal(game.lastPacked.length, 7);
  assert.ok(game.players[0].score >= 70);
});

test("the bot extends DOB and skips a JÓ connected only through DOBJ", () => {
  const game = makeGame(["J", "Ó"], verticalDob);

  const candidates = bot_turn(game);

  assert.ok(candidates.every((word) => word.some((tile) => tile.confirmed)));
  assert.deepEqual(game.lastPacked.map(({ letter, place }) => [letter, place]), [
    ["J", "board-10-7"],
  ]);
  assert.equal(game.players[0].score, 9);
});

test("rejects a human JÓ connected only through DOBJ", () => {
  const game = makeGame([], [
    ...verticalDob,
    ["J", 10, 7, false],
    ["Ó", 10, 8, false],
  ]);

  assert.equal(gather_words(game, game.players[1]), undefined);
  const rack = game.allLetters.filter(({ place }) => place === "player-Player");
  assert.deepEqual(rack.map(({ letter }) => letter), ["J", "Ó"]);
});

test("the bot scores a straight extension and its perpendicular word", () => {
  const game = makeGame(["K", "I"], crossingBoard);

  bot_turn(game);

  assert.deepEqual(game.lastPacked.map(({ letter, place }) => [letter, place]), [
    ["K", "board-8-8"],
    ["I", "board-10-8"],
  ]);
  assert.equal(game.players[0].score, 8); // OKAI and OK
});

test("the bot checks perpendicular words before the anchor in a straight extension", () => {
  const game = makeGame(["É", "O", "K"], [
    ["L", 7, 7],
    ["O", 7, 8],
    ["B", 7, 9],
    ["É", 8, 9],
    ["L", 9, 9],
  ]);

  const candidates = bot_turn(game);
  const spellings = candidates
    .filter((word) => word[0].place === "board-8-7")
    .map(letters_to_string);

  assert.ok(spellings.includes("ÉKÉ")); // Its first É forms LÉ above it.
  assert.ok(!spellings.includes("OKÉ")); // Its O would form LO above it.
});

test("accepts a straight human extension and its perpendicular word", () => {
  const game = makeGame([], [
    ...crossingBoard,
    ["K", 8, 8, false],
    ["I", 10, 8, false],
  ]);

  const { allWords } = gather_words(game, game.players[1]);

  assert.deepEqual(allWords.sort(), ["OK", "OKAI"]);
});

test("rejects tiles placed on separate lines even when each forms a word", () => {
  const game = makeGame([], [
    ...verticalDob,
    ["Ó", 7, 8, false],
    ["J", 10, 7, false],
  ]);

  assert.equal(gather_words(game, game.players[1]), undefined);
  const rack = game.allLetters.filter(({ place }) => place === "player-Player");
  assert.deepEqual(rack.map(({ letter }) => letter), ["Ó", "J"]);
});

test("allows an empty pass after the opening", () => {
  const game = makeGame([], verticalDob);

  assert.deepEqual(gather_words(game, game.players[1]), {
    goodWords: [],
    allWords: [],
  });
});

test("rejects a human move disconnected from the existing board", () => {
  const game = makeGame([], [
    ["A", 7, 7], ["J", 7, 8],
    ["GY", 9, 4, false], ["Ű", 9, 5, false], ["R", 9, 6, false],
  ]);

  assert.equal(gather_words(game, game.players[1]), undefined);
  assert.equal(game.allLetters.filter(({ place }) => place === "player-Player").length, 3);
});

test("keeps wildcard substitutions isolated when exploring digraphs", () => {
  const wildcard = { id: 1, letter: "", points: null, isWild: true };
  const matches = extend_left(
    7, 7, 1, [wildcard], new Map([["7,6", ["GY", "SZ"]]]),
    createTileSearch(getHungarianLexicon(), alphabet_hu_HU, letters_hu_HU),
  );

  assert.deepEqual(matches.map(([prefix]) => prefix[0].letter).sort(), ["GY", "SZ"]);
  assert.equal(wildcard.letter, "");
  assert.equal(wildcard.points, null);
});

test("exchanges tiles when no Hungarian opening fits", () => {
  const game = makeGame(["Ű"]);

  bot_turn(game);

  assert.deepEqual(game.lastPacked, []);
  assert.equal(game.players[0].score, 0);
  assert.equal(game.playerInTurn, "Player");
});

test("surrenders when no Hungarian move fits and the bag is empty", () => {
  const game = makeGame(["Ű"], [], []);

  bot_turn(game);

  assert.deepEqual(game.lastPacked, []);
  assert.equal(game.players[0].surrendered, true);
  assert.equal(game.playerInTurn, "Player");
});
