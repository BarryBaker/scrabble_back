function extend_right(row, col, rack, board, prefix, crossChecks, transposed, search) {
  const results = [];
  const start = col - prefix.length;
  const word = [...prefix];
  const { dictionary } = search;

  function recurse(nextCol, available, state) {
    const cell = board[row][nextCol];
    if (cell && cell.id !== null) {
      const target = dictionary.advance(state, cell.letter);
      if (target !== null) {
        word.push(cell);
        recurse(nextCol + 1, available, target);
        word.pop();
      }
      return;
    }

    if (nextCol > col && word.length > 1 && dictionary.isTerminalState(state)) {
      results.push(word.map((tile, index) => {
        const tileRow = transposed ? start + index : row;
        const tileCol = transposed ? row : start + index;
        return { ...tile, row: tileRow, col: tileCol, place: `board-${tileRow}-${tileCol}` };
      }));
    }
    if (!cell || !available) return;

    const crossLetters = crossChecks.get(`${row},${nextCol}`);
    search.forEachPlayableTile(rack, available, state, crossLetters, (tile, remaining, target) => {
      word.push(tile);
      recurse(nextCol + 1, remaining, target);
      word.pop();
    });
  }

  let state = dictionary.root;
  for (const tile of prefix) {
    state = dictionary.advance(state, tile.letter);
    if (state === null) return results;
  }
  recurse(col, (1 << rack.length) - 1, state);
  return results;
}

module.exports = { extend_right };
