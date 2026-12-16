const assert = require("node:assert/strict");
const test = require("node:test");
const Game = require("../src/game/game");
const { playBotTurn, lettersToString } = require("../src/bot");

function playOpening(difficulty) {
  const game = new Game(1, "Solo game", 2, "en_GB", difficulty);
  const { botName } = game;
  game.players = [
    { name: botName, score: 0, surrendered: false },
    { name: "Player", score: 0, surrendered: false },
  ];
  game.playerInTurn = botName;
  game.status = "active";

  const rack = [..."ADIW"].map((letter) =>
    game.allLetters.find((tile) => tile.letter === letter),
  );
  for (const tile of rack) tile.place = `player-${botName}`;
  game.allLetters = [
    ...rack,
    ...game.allLetters.filter((tile) => !rack.includes(tile)),
  ];

  playBotTurn(game);

  assert.equal(game.playerInTurn, "Player");
  const played = [...game.lastPacked].sort(
    (first, second) => first.place.split("-")[2] - second.place.split("-")[2],
  );
  return { word: lettersToString(played), score: game.players[0].score };
}

test("easy can pick a low-scoring or high-scoring opening", (t) => {
  let roll = 0;
  t.mock.method(Math, "random", () => roll);

  assert.deepEqual(playOpening("easy"), { word: "AD", score: 6 });
  roll = 0.99;
  assert.deepEqual(playOpening("easy"), { word: "WAD", score: 14 });
});

test("medium samples from the average score and above", (t) => {
  let roll = 0;
  t.mock.method(Math, "random", () => roll);

  // AD, AID, DA, ID, and WAD score 6, 8, 6, 6, and 14. Only AID and WAD meet the 8-point mean.
  assert.deepEqual(playOpening("medium"), { word: "AID", score: 8 });
  roll = 0.99;
  assert.deepEqual(playOpening("medium"), { word: "WAD", score: 14 });
});

test("hard always picks the highest-scoring opening", (t) => {
  t.mock.method(Math, "random", () => 0);

  assert.deepEqual(playOpening("hard"), { word: "WAD", score: 14 });
});

test("omitted and unrecognized difficulty use medium", (t) => {
  t.mock.method(Math, "random", () => 0);

  assert.deepEqual(playOpening(), { word: "AID", score: 8 });
  assert.deepEqual(playOpening("unknown"), { word: "AID", score: 8 });
});

test("the only active bot ends the game when it cannot play even with tiles in the bag", () => {
  const game = new Game(1, "Solo game", 2, "en_GB");
  const { botName } = game;
  const bot = { name: botName, score: 0, surrendered: false };
  game.players = [bot, { name: "Player", score: 0, surrendered: true }];
  game.playerInTurn = botName;
  game.status = "active";
  game.allLetters.find(({ letter }) => letter === "Q").place = `player-${botName}`;

  playBotTurn(game);

  assert.equal(bot.surrendered, true);
  assert.equal(game.status, "finished");
  assert.ok(game.bag().length > 0);
});
