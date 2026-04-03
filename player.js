class Player {
  constructor(id, name, ws) {
    this.id = id || null;
    this.name = name;
    this.ws = ws;
    this.score = 0;
    this.surrendered = false;
  }

  addScore(points) {
    this.score += points;
  }
}

module.exports = { Player };
