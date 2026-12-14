const { randomUUID } = require("node:crypto");
const Game = require("./game");

class GameStore {
  constructor(send, recordMove) {
    this.send = send;
    this.recordMove = recordMove;
    this.games = new Map();
  }

  create({ mode, requiredPlayers, language, difficulty }) {
    let highestRoomNumber = 0;
    for (const { name } of this.games.values()) {
      const match = /^Room (\d+)$/.exec(name);
      if (match) highestRoomNumber = Math.max(highestRoomNumber, Number(match[1]));
    }

    const game = new Game(
      randomUUID(),
      `Room ${highestRoomNumber + 1}`,
      requiredPlayers,
      language,
      difficulty,
      this.send,
      this.recordMove,
    );
    game.mode = mode;
    this.games.set(game.id, game);
    return game;
  }

  get(id) {
    return this.games.get(id);
  }

  remove(id) {
    this.games.delete(id);
  }

  values() {
    return this.games.values();
  }

  waiting() {
    return Array.from(this.games.values()).filter((game) => game.status === "waiting");
  }
}

module.exports = { GameStore };
