const { buildBoard, pendingTiles } = require("./board");
const { BOARD_SIZE, CENTER_CELL } = require("./constants");

function collectWordsAlongLines(board, horizontal) {
  const words = [];
  for (let line = 0; line < BOARD_SIZE; line++) {
    let word = [];
    for (let offset = 0; offset < BOARD_SIZE; offset++) {
      const row = horizontal ? line : offset;
      const col = horizontal ? offset : line;
      const cell = board[row][col];
      if (cell.id !== null) {
        const { letter, points, confirmed } = cell;
        word.push({ letter, points, confirmed, row, col });
      } else {
        if (word.length > 1) words.push(word);
        word = [];
      }
    }
    if (word.length > 1) words.push(word);
  }
  return words;
}

function collectTurnWords(tiles) {
  const placedCount = pendingTiles(tiles).length;
  if (placedCount === 0) return { goodWords: [], allWords: [] };

  const board = buildBoard(tiles);
  const words = [
    ...collectWordsAlongLines(board, true),
    ...collectWordsAlongLines(board, false),
  ];
  const opening = !board.some((row) => row.some((cell) => cell.confirmed));
  const goodWords = words.filter((word) => word.some((tile) => !tile.confirmed));
  const mainWord = goodWords.find(
    (word) =>
      word.filter((tile) => !tile.confirmed).length === placedCount &&
      (opening || word.length > placedCount),
  );

  // The opening word starts at the center square and runs horizontally.
  if (!mainWord) return;
  if (opening && (
    mainWord[0].col !== CENTER_CELL || mainWord.some((tile) => tile.row !== CENTER_CELL)
  )) {
    return;
  }

  return {
    goodWords,
    allWords: goodWords.map((word) => word.map((tile) => tile.letter).join("")),
  };
}

module.exports = { collectTurnWords };
