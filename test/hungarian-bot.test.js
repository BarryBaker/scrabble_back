const assert = require("node:assert/strict");
const test = require("node:test");
const Game = require("../game");
const { bot_turn, letters_to_string } = require("../bot/bot");
const { extend_left } = require("../bot/extend_left");
const { createTileSearch } = require("../bot/tile-search");
const { getHungarianLexicon } = require("../bot/hungarian-lexicon");
const { alphabet_hu_HU, letters_hu_HU } = require("../letters");
const { gather_words } = require("../websocket/turnUtils");

const botName = "Mr. Scrabble";
const pointsByLetter = new Map(letters_hu_HU.map(({ letter, points }) => [letter, points]));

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

test("scores a parallel move and both perpendicular words", () => {
  const game = makeGame(["SZ", "Ó"], [["A", 7, 7], ["J", 7, 8]]);

  bot_turn(game);

  assert.deepEqual(game.lastPacked.map(({ letter, place }) => [letter, place]), [
    ["SZ", "board-8-7"],
    ["Ó", "board-8-8"],
  ]);
  assert.equal(game.players[0].score, 19); // SZÓ, ASZ, JÓ
});

test("accepts the same connected parallel move from a human player", () => {
  const game = makeGame([], [
    ["A", 7, 7], ["J", 7, 8],
    ["SZ", 8, 7, false], ["Ó", 8, 8, false],
  ]);

  const { allWords } = gather_words(game, game.players[1]);

  assert.deepEqual(allWords.sort(), ["ASZ", "JÓ", "SZÓ"]);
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
