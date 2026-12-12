const { buildBoard } = require("../game/board");
const { BOT_NAME } = require("../game/constants");
const { chooseMove, findMoves, lettersToString } = require("./move-search");

function playBotTurn(game) {
  const player = game.players.find(({ name }) => name === BOT_NAME);
  const rack = game.rack(player);
  const moves = findMoves(buildBoard(game.allLetters), rack, game.language);

  if (moves.length === 0) {
    const hasOpponent = game.players.some((opponent) => opponent !== player && !opponent.surrendered);
    if (hasOpponent && game.bag().length > 0) {
      game.exchangeLetters(player);
    } else {
      game.surrender(player);
    }
    return;
  }

  const { word, score } = chooseMove(moves, game.botDifficulty);
  const tilesById = new Map(game.allLetters.map((tile) => [tile.id, tile]));
  for (const placed of word) {
    if (placed.confirmed) continue;
    const tile = tilesById.get(placed.id);
    tile.place = placed.place;
    if (placed.isWild) {
      tile.letter = placed.letter;
      tile.points = placed.points;
    }
  }

  if (game.commitTurn(player, score)) return moves.map(({ word }) => word);
}

module.exports = { playBotTurn, lettersToString };
