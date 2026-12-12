const layout = require("./layout");

function isBoardTile(tile) {
  return tile.place.startsWith("board-");
}

function pendingTiles(tiles) {
  return tiles.filter((tile) => isBoardTile(tile) && !tile.confirmed);
}

function buildBoard(tiles) {
  const board = layout.map((row) =>
    row.map((text) => ({
      id: null,
      letter: null,
      points: null,
      confirmed: null,
      text,
    })),
  );

  for (const tile of tiles.filter(isBoardTile)) {
    const [, row, col] = tile.place.split("-");
    board[Number(row)][Number(col)] = {
      id: tile.id,
      letter: tile.letter,
      points: tile.points,
      confirmed: tile.confirmed,
    };
  }
  return board;
}

module.exports = { buildBoard, isBoardTile, pendingTiles };
