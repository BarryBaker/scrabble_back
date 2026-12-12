const { getLanguage, getBotLexicon } = require("../languages");
const { BINGO_BONUS, CENTER_CELL, RACK_SIZE } = require("../game/constants");
const { calculateScore } = require("../game/score");
const { extendLeft, extendRight } = require("./extend");
const { createTileSearch } = require("./tile-search");
const {
  countLeftPrefixSlots,
  findAnchors,
  getCrossChecks,
  getCrossWords,
  getLeftPrefix,
} = require("./board-search");

function lettersToString(letters) {
  return letters.map(({ letter }) => letter).join("");
}

function findWords(board, rack, language, lexicon) {
  const { alphabet, letters, bot, isAllowedWord } = language;
  const search = createTileSearch(lexicon, alphabet, letters);
  if (board.every((row) => row.every((cell) => cell.id === null))) {
    return extendRight(
      CENTER_CELL, CENTER_CELL, rack, board, [], new Map(), false, search,
    );
  }

  const words = [];
  const leftPrefixes = bot.reuseLeftPrefixes ? new Map() : null;

  function searchDirection(board, transposed) {
    const crossChecks = getCrossChecks(board, alphabet, lexicon, isAllowedWord);
    let previousAnchorRow = -1;
    let previousAnchorCol = -1;
    for (const [row, col] of findAnchors(board)) {
      function searchFromAnchor(prefix, remainingRack) {
        const matches = extendRight(
          row, col, remainingRack, board, prefix, crossChecks, transposed, search,
        );
        for (const word of matches) words.push(word);
      }

      searchFromAnchor(getLeftPrefix(board, row, col), rack);
      let limit = Math.min(countLeftPrefixSlots(board, row, col), rack.length - 1);
      if (leftPrefixes && previousAnchorRow === row) {
        // Moves covering an earlier anchor are already generated from there.
        limit = Math.min(limit, col - previousAnchorCol - 1);
      }
      previousAnchorRow = row;
      previousAnchorCol = col;

      let canReusePrefix = leftPrefixes !== null;
      for (let length = 1; length <= limit; length++) {
        // A cross check ties this and every longer prefix to this position.
        if (crossChecks.has(`${row},${col - length}`)) canReusePrefix = false;
        let prefixes = canReusePrefix ? leftPrefixes.get(length) : undefined;
        if (!prefixes) {
          prefixes = extendLeft(row, col, length, rack, crossChecks, search);
          if (canReusePrefix) leftPrefixes.set(length, prefixes);
        }
        for (const [prefix, remainingRack] of prefixes) {
          searchFromAnchor(prefix, remainingRack);
        }
      }
    }
  }

  searchDirection(board, false);
  searchDirection(board[0].map((_, col) => board.map((row) => row[col])), true);
  return words;
}

function findMoves(board, rack, languageCode) {
  const language = getLanguage(languageCode);
  const lexicon = getBotLexicon(languageCode);
  const moves = [];

  for (const word of findWords(board, rack, language, lexicon)) {
    if (!language.isAllowedWord(lettersToString(word), word.length)) continue;
    const scoredWords = language.bot.scoreCrossWords
      ? [word, ...getCrossWords(word, board)]
      : [word];
    const score = calculateScore(scoredWords);
    const bingo = language.bot.rankBingos &&
      word.filter((tile) => !tile.confirmed).length === RACK_SIZE;
    moves.push({ word, score, selectionScore: score + (bingo ? BINGO_BONUS : 0) });
  }
  return moves;
}

function chooseMove(moves, difficulty) {
  if (difficulty === "hard") {
    return moves.reduce((best, move) =>
      move.selectionScore > best.selectionScore ? move : best,
    );
  }

  let eligibleMoves = moves;
  if (difficulty !== "easy") {
    const total = moves.reduce((sum, move) => sum + move.selectionScore, 0);
    const mean = total / moves.length;
    eligibleMoves = moves.filter((move) => move.selectionScore >= mean);
  }
  return eligibleMoves[Math.floor(Math.random() * eligibleMoves.length)];
}

module.exports = { chooseMove, findMoves, lettersToString };
