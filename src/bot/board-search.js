function findAnchors(board) {
  const anchors = [];
  for (const [row, cells] of board.entries()) {
    for (const [col, cell] of cells.entries()) {
      if (!cell.letter && (cells[col - 1]?.letter || cells[col + 1]?.letter)) {
        anchors.push([row, col]);
      }
    }
  }
  return anchors;
}

function getCrossChecks(board, alphabet, lexicon, isAllowedWord) {
  const checks = new Map();
  for (const [row, cells] of board.entries()) {
    // Rows without board tiles have no anchors in this search direction.
    if (cells.every(({ letter }) => !letter)) continue;

    for (const [col, cell] of cells.entries()) {
      const verticalNeighbor = board[row - 1]?.[col].letter || board[row + 1]?.[col].letter;
      if (cell.letter || !verticalNeighbor) continue;

      let before = "";
      let after = "";
      let tileCount = 1;
      for (let r = row - 1; board[r]?.[col].letter; r--) {
        before = board[r][col].letter + before;
        tileCount++;
      }
      for (let r = row + 1; board[r]?.[col].letter; r++) {
        after += board[r][col].letter;
        tileCount++;
      }

      const allowedTiles = alphabet.filter((tile) => {
        const spelling = before + tile + after;
        return lexicon.isValidWord(spelling) && isAllowedWord(spelling, tileCount);
      });
      checks.set(`${row},${col}`, allowedTiles);
    }
  }
  return checks;
}

function getLeftPrefix(board, row, anchorCol) {
  const prefix = [];
  for (let col = anchorCol - 1; col >= 0 && board[row][col].id != null; col--) {
    const { id, letter, points, confirmed } = board[row][col];
    prefix.unshift({ id, letter, points, confirmed });
  }
  return prefix;
}

function countLeftPrefixSlots(board, row, anchorCol) {
  let col = anchorCol - 1;
  while (col >= 0 && board[row][col].id == null) col--;

  const emptyCells = anchorCol - 1 - col;
  // The slot beside an occupied cell is another anchor with its own search.
  return col < 0 ? emptyCells : emptyCells - 1;
}

function getCrossWords(word, board) {
  const horizontal = word[0].row === word[1].row;
  const rowStep = horizontal ? 1 : 0;
  const colStep = horizontal ? 0 : 1;
  const crossWords = [];

  for (const tile of word) {
    if (tile.confirmed) continue;
    const crossWord = [tile];
    for (const direction of [-1, 1]) {
      let row = tile.row + rowStep * direction;
      let col = tile.col + colStep * direction;
      while (board[row]?.[col]?.id != null) {
        const neighbor = { ...board[row][col], row, col };
        if (direction === -1) crossWord.unshift(neighbor);
        else crossWord.push(neighbor);
        row += rowStep * direction;
        col += colStep * direction;
      }
    }
    if (crossWord.length > 1) crossWords.push(crossWord);
  }
  return crossWords;
}

module.exports = {
  countLeftPrefixSlots,
  findAnchors,
  getCrossChecks,
  getCrossWords,
  getLeftPrefix,
};
