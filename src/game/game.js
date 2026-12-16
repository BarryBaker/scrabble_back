const {
  createTileBag,
  DEFAULT_LANGUAGE,
  getLanguage,
} = require("../languages");
const { validateWords } = require("../languages/hunspell");
const { buildBoard, isBoardTile, pendingTiles } = require("./board");
const { BINGO_BONUS, BOARD_SIZE, BOT_NAME, RACK_SIZE } = require("./constants");
const { calculateScore } = require("./score");
const { shuffle } = require("./shuffle");
const { collectTurnWords } = require("./turn-words");

const BOT_DIFFICULTIES = ["easy", "medium", "hard"];

class Game {
  constructor(
    id,
    name,
    requiredPlayers = 2,
    language = DEFAULT_LANGUAGE,
    botDifficulty = "medium",
    send = () => {},
    recordMove,
  ) {
    this.id = id;
    this.name = name;
    this.requiredPlayers = requiredPlayers;
    this.language = language;
    this.botDifficulty = BOT_DIFFICULTIES.includes(botDifficulty)
      ? botDifficulty
      : "medium";
    this.send = send;
    this.recordMove = recordMove;
    this.players = [];
    this.playerInTurn = null;
    this.lastPacked = [];
    this.status = "waiting";
    this.validatingTurn = false;
    this.allLetters = createTileBag(language);
    this.botName = BOT_NAME[language][this.botDifficulty];
    shuffle(this.allLetters);
  }

  rack(player) {
    return this.allLetters.filter(
      (tile) => tile.place === `player-${player.name}`,
    );
  }

  bag() {
    return this.allLetters.filter((tile) => tile.place === "bag");
  }

  broadcast(message) {
    for (const player of this.players) this.send(player, message);
  }

  publishBoard() {
    this.broadcast({
      type: "update-board",
      board: buildBoard(this.allLetters),
    });
  }

  scores() {
    return Object.fromEntries(
      this.players.map(({ name, score }) => [name, score]),
    );
  }

  publishScores() {
    this.broadcast({ type: "update-score", scores: this.scores() });
  }

  publishTurn() {
    this.broadcast({ type: "turn", player: this.playerInTurn });
  }

  publishBagCount() {
    this.broadcast({
      type: "remaining-letters",
      remainingLetters: this.bag().length,
    });
  }

  publishRack(player, letters = this.rack(player)) {
    this.send(player, { type: "update-letters", letters });
  }

  publishLastPacked() {
    this.broadcast({ type: "lastpacked", lastPacked: this.lastPacked });
  }

  sendRacks() {
    for (const player of this.players) this.publishRack(player);
  }

  fillLetters(player) {
    const newTiles = this.bag().slice(0, RACK_SIZE - this.rack(player).length);
    for (const tile of newTiles) tile.place = `player-${player.name}`;
    // console.log("\n");
    // console.log(this.id);
    // console.log(this.players.map((p) => `${p.name}:${p.score}`).join(", "));
    // console.log(
    //   this.allLetters
    //     .map((t) => (t.place.includes("bag") ? null : `${t.letter}:${t.place}`))
    //     .filter(Boolean)
    //     .join("\n"),
    // );

    this.publishRack(player);
    this.publishBagCount();
  }

  startGame() {
    this.status = "active";
    shuffle(this.players);
    for (const player of this.players) this.fillLetters(player);
    const first = Math.floor(Math.random() * this.players.length);
    this.playerInTurn = this.players[first].name;

    for (const player of this.players) {
      const message = {
        type: "new-player",
        name: player.name,
        roomId: this.id,
        roomName: this.name,
      };
      if (player.guestToken) message.guestToken = player.guestToken;
      this.send(player, message);
    }
    this.broadcast({
      type: "players",
      players: this.players.map(({ name }) => name),
    });
    this.broadcast({ type: "start-game", roomId: this.id });
    this.publishTurn();
    this.publishBoard();
    this.publishScores();
  }

  sendReconnectState(player) {
    this.send(player, { type: "start-game", roomId: this.id });
    this.broadcast({
      type: "players",
      players: this.players.map(({ name }) => name),
      requiredPlayers: this.requiredPlayers,
    });
    this.publishBoard();
    this.sendRacks();
    this.publishTurn();
    this.publishScores();
    this.publishLastPacked();
    this.publishBagCount();
  }

  canAct(player) {
    return (
      this.status === "active" &&
      !this.validatingTurn &&
      this.playerInTurn === player.name
    );
  }

  placeTile(player, { rowIndex, colIndex, id, desiredLetter }) {
    if (
      !Number.isInteger(rowIndex) ||
      rowIndex < 0 ||
      rowIndex >= BOARD_SIZE ||
      !Number.isInteger(colIndex) ||
      colIndex < 0 ||
      colIndex >= BOARD_SIZE
    )
      return;

    const target = `board-${rowIndex}-${colIndex}`;
    if (this.allLetters.some((tile) => tile.place === target)) return;

    const tile = this.rack(player).find(
      (candidate) => candidate.id === Number(id),
    );
    if (!tile) return;
    if (tile.isWild) {
      const { letters } = getLanguage(this.language);
      const match = letters.find(
        ({ letter }) => letter && letter === desiredLetter,
      );
      if (!match) return;
      tile.letter = match.letter;
      tile.points = match.points;
    } else if (desiredLetter) {
      return;
    }

    tile.place = target;
    this.sendRacks();
    this.publishBoard();
  }

  packBackLetters(playerName) {
    for (const tile of pendingTiles(this.allLetters)) {
      tile.place = `player-${playerName}`;
      if (tile.isWild) {
        tile.letter = "";
        tile.points = null;
      }
    }
    this.publishBoard();
    this.sendRacks();
  }

  async submitTurn(player) {
    if (!this.canAct(player)) return;
    const turn = collectTurnWords(this.allLetters);
    if (!turn) {
      this.packBackLetters(player.name);
      return;
    }

    const { goodWords, allWords } = turn;
    this.validatingTurn = true;
    try {
      const validWords = await validateWords(
        allWords,
        this.language,
        goodWords.map((word) => word.length),
      );
      // Leaving can cancel the game while its word check is in flight.
      if (this.status !== "active") return;
      if (validWords.length === allWords.length) {
        this.commitTurn(player, calculateScore(goodWords));
        return true;
      }
      this.packBackLetters(player.name);
    } finally {
      this.validatingTurn = false;
    }
  }

  commitTurn(player, baseScore) {
    this.lastPacked = pendingTiles(this.allLetters);
    player.score += baseScore;
    if (this.lastPacked.length === RACK_SIZE) player.score += BINGO_BONUS;

    this.recordMove?.(this, {
      letters: this.allLetters
        .filter(({ place }) => place !== "bag")
        .map(({ letter, place }) => ({ letter, place })),
      score: this.scores(),
    });

    this.publishLastPacked();
    this.publishScores();

    if (this.rack(player).length === 0 && this.bag().length === 0) {
      this.endGame(player);
      return false;
    }

    this.confirmTiles();
    this.publishBoard();
    this.advanceTurn(player);
    this.fillLetters(player);
    return true;
  }

  confirmTiles() {
    for (const tile of this.allLetters.filter(isBoardTile))
      tile.confirmed = true;
  }

  advanceTurn(player) {
    const active = this.players.filter((candidate) => !candidate.surrendered);
    const currentIndex = active.indexOf(player);
    this.playerInTurn = active[(currentIndex + 1) % active.length].name;
    this.publishTurn();
  }

  exchangeLetters(player) {
    if (pendingTiles(this.allLetters).length) return false;
    for (const tile of this.rack(player)) tile.place = "bag";
    shuffle(this.allLetters);
    this.fillLetters(player);
    this.advanceTurn(player);
    return true;
  }

  shuffleRack(player) {
    if (pendingTiles(this.allLetters).length) return;
    const rack = this.rack(player);
    shuffle(rack);
    this.publishRack(player, rack);
  }

  surrender(player) {
    if (pendingTiles(this.allLetters).length) return false;
    player.surrendered = true;
    if (this.players.every((candidate) => candidate.surrendered)) {
      this.endGame();
    } else {
      this.advanceTurn(player);
    }
    return true;
  }

  endGame(winner) {
    this.status = "finished";
    this.confirmTiles();
    this.publishBoard();

    let remainingPoints = 0;
    for (const player of this.players) {
      const points = this.rack(player).reduce(
        (total, tile) => total + tile.points,
        0,
      );
      player.score -= points;
      remainingPoints += points;
    }
    if (winner) winner.score += remainingPoints;

    this.publishScores();
    this.broadcast({ type: "end-game" });
  }

  cancel(player) {
    this.status = "canceled";
    if (player)
      this.broadcast({ type: "room-canceled", playerName: player.name });
  }
}

module.exports = Game;
