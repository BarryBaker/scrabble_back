const boardSize = 15; // Assuming a 15x15 Scrabble board

function collectWordsInDirection(newboard, isHorizontal) {
  const words = [];
  for (let i = 0; i < boardSize; i++) {
    let word = [];
    for (let j = 0; j < boardSize; j++) {
      const letterObj = isHorizontal ? newboard[i][j] : newboard[j][i];
      if (letterObj) {
        word.push({
          ...letterObj,
          row: isHorizontal ? i : j,
          col: isHorizontal ? j : i,
        });
      } else if (word.length > 1) {
        words.push(word);
        word = [];
      } else {
        word = [];
      }
    }
    if (word.length > 1) {
      words.push(word);
    }
  }
  return words;
}

function gather_words(room, player) {
  const newboard = Array.from({ length: boardSize }, () =>
    Array(boardSize).fill(null)
  );
  // Place the letters on the board
  const boardLetters = room.allLetters.filter((letter) =>
    letter.place.startsWith("board")
  );
  const placedCount = boardLetters.filter((letter) => !letter.confirmed).length;
  if (placedCount === 0) return { goodWords: [], allWords: [] };

  for (let letterObj of boardLetters) {
    const [_, row, col] = letterObj.place.split("-");
    newboard[parseInt(row)][parseInt(col)] = {
      letter: letterObj.letter,
      confirmed: letterObj.confirmed,
      points: letterObj.points,
    };
  }

  const words = collectWordsInDirection(newboard, true).concat(
    collectWordsInDirection(newboard, false)
  );

  const opening = placedCount === boardLetters.length;
  const goodWords = words.filter((word) =>
    word.some((letter) => !letter.confirmed),
  );
  const mainWord = goodWords.find(
    (word) =>
      word.filter((letter) => !letter.confirmed).length === placedCount &&
      (opening || word.length > placedCount),
  );
  if (
    !mainWord ||
    (opening &&
      (mainWord[0].col !== 7 || mainWord.some((letter) => letter.row !== 7)))
  ) {
    room.packBackLetters(player.name);
    return;
  }

  const allWords = goodWords.map((word) =>
    word.map((letter) => letter.letter).join("")
  );
  return { goodWords, allWords };
}

module.exports = {
  gather_words,
};
