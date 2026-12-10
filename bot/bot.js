const { buildBoard } = require("../gameTools");
const { surrender } = require("../websocket/surrender");
const { changeLetters } = require("../websocket/changeLetters");
const { dawgHelper } = require("../DAWGHelper");
const { dawgHelperNL } = require("../DAWGHelper_NL");
const { getHungarianLexicon } = require("./hungarian-lexicon");
const {
  alphabet_en_GB,
  letters_en_GB,
  alphabet_nl_NL,
  letters_nl_NL,
  alphabet_hu_HU,
  letters_hu_HU,
} = require("../letters");
const { extend_right } = require("./extend_right");
const { extend_left } = require("./extend_left");
const { createTileSearch } = require("./tile-search");
const { getNextPlayer, removeRoomById } = require("../utils");
const {
  find_anchor_cells,
  find_interfering_cells,
  find_valid_letters_for_interfering_cells,
  build_left_prefix,
  count_empty_left,
} = require("./utils");
const { calculateScore } = require("../calcScore");
const { isAllowedHungarianWord } = require("../hungarian-word-rules");

dawgHelper.initialize();
dawgHelperNL.initialize();

function letters_to_string(letters) {
  return letters.map((tile) => tile.letter).join("");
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

function chooseMove(moves, difficulty) {
  if (difficulty === "hard") {
    return moves.reduce((best, move) =>
      move.score > best.score ? move : best,
    );
  }

  let eligibleMoves = moves;
  if (difficulty !== "easy") {
    const totalScore = moves.reduce((total, move) => total + move.score, 0);
    const averageScore = totalScore / moves.length;
    eligibleMoves = moves.filter((move) => move.score >= averageScore);
  }
  return eligibleMoves[Math.floor(Math.random() * eligibleMoves.length)];
}

function bot_turn(room) {
  const isHungarian = room.language === "hu_HU";
  const isDutch = room.language === "nl_NL";
  let lexicon = dawgHelper;
  let alphabet = alphabet_en_GB;
  let letters = letters_en_GB;
  if (isHungarian) {
    lexicon = getHungarianLexicon();
    alphabet = alphabet_hu_HU;
    letters = letters_hu_HU;
  } else if (isDutch) {
    lexicon = dawgHelperNL;
    alphabet = alphabet_nl_NL;
    letters = letters_nl_NL;
  }

  const board = buildBoard(room.allLetters);
  const botPlayer = room.players.find(
    (player) => player.name === "Mr. Scrabble",
  );
  const rack = room.allLetters.filter(
    (tile) => tile.place === "player-Mr. Scrabble",
  );
  const isBoardEmpty = board.every((row) =>
    row.every((cell) => cell.id === null),
  );
  const words = [];
  const leftPrefixes = isHungarian ? new Map() : null;
  const search = createTileSearch(lexicon, alphabet, letters);

  function searchDirection(board, transposed) {
    const converted = board.map((row) => row.map((cell) => cell.letter || ""));
    const [rows, cols] = [board.length, board[0].length];
    const anchors = find_anchor_cells(converted, rows, cols);
    const interfering = find_interfering_cells(converted, rows, cols);
    const crossLetters = find_valid_letters_for_interfering_cells(
      converted,
      interfering,
      alphabet,
      lexicon,
      rows,
    );
    let previousAnchorRow = -1;
    let previousAnchorCol = -1;
    for (const [row, col] of anchors) {
      function searchFromAnchor(prefix, remainingRack) {
        const matches = extend_right(
          row,
          col,
          remainingRack,
          board,
          prefix,
          crossLetters,
          transposed,
          search,
        );
        for (const word of matches) words.push(word);
      }

      searchFromAnchor(build_left_prefix(board, row, col), rack);
      let limit = Math.min(count_empty_left(board, row, col), rack.length - 1);
      if (isHungarian && previousAnchorRow === row) {
        // Moves covering an earlier anchor are already generated from there.
        limit = Math.min(limit, col - previousAnchorCol - 1);
      }
      previousAnchorRow = row;
      previousAnchorCol = col;
      let canReusePrefix = leftPrefixes !== null;
      for (let length = 1; length <= limit; length++) {
        // A cross check ties this and every longer prefix to this position.
        if (canReusePrefix && crossLetters.has(`${row},${col - length}`)) {
          canReusePrefix = false;
        }
        let prefixes = canReusePrefix ? leftPrefixes.get(length) : undefined;
        if (!prefixes) {
          prefixes = extend_left(row, col, length, rack, crossLetters, search);
          if (canReusePrefix) leftPrefixes.set(length, prefixes);
        }
        for (const [prefix, remainingRack] of prefixes) {
          searchFromAnchor(prefix, remainingRack);
        }
      }
    }
  }

  if (isBoardEmpty) {
    const openings = extend_right(
      7,
      7,
      rack,
      board,
      [],
      new Map(),
      false,
      search,
    );
    for (const word of openings) words.push(word);
  } else {
    searchDirection(board, false);
    searchDirection(
      board[0].map((_, col) => board.map((row) => row[col])),
      true,
    );
  }

  const scoredMoves = [];
  for (const word of words) {
    const scoredWords = isHungarian
      ? [word, ...getCrossWords(word, board)]
      : [word];
    if (
      isHungarian &&
      scoredWords.some(
        (tiles) =>
          tiles.length === 2 &&
          !isAllowedHungarianWord(letters_to_string(tiles), tiles.length),
      )
    ) continue;

    const bingo =
      isHungarian && word.filter((tile) => !tile.confirmed).length === 7
        ? 50
        : 0;
    const score = calculateScore(scoredWords) + bingo;
    // console.log(`Word: ${letters_to_string(word)}, Score: ${score}`);
    scoredMoves.push({ word, score });
  }

  if (scoredMoves.length === 0) {
    if (room.allLetters.some((tile) => tile.place === "bag")) {
      changeLetters(room, botPlayer);
    } else {
      surrender(room, botPlayer);
    }
    return;
  }

  const difficulty = room.botDifficulty ?? "medium";
  const { word: selectedWord, score: selectedScore } = chooseMove(
    scoredMoves,
    difficulty,
  );
  // console.log(
  //   `Selected word (${difficulty}): ${letters_to_string(selectedWord)}, Score: ${selectedScore}`,
  // );
  for (const placed of selectedWord) {
    const tile = room.allLetters.find(({ id }) => id === placed.id);
    if (!tile) continue;
    tile.place = placed.place;
    if (placed.isWild) {
      tile.letter = placed.letter;
      tile.points = placed.points;
    }
  }

  botPlayer.score += selectedScore;
  const newTiles = room.allLetters.filter(
    (tile) => tile.place.startsWith("board") && !tile.confirmed,
  );
  if (!isHungarian && newTiles.length === 7) botPlayer.score += 50;

  room.lastPacked = newTiles;
  room.broadcast({ type: "lastpacked", lastPacked: room.lastPacked });
  room.broadcast({
    type: "update-score",
    scores: room.players.reduce((scores, player) => {
      scores[player.name] = player.score;
      return scores;
    }, {}),
  });

  const hasTilesLeft = room.allLetters.some(
    (tile) => tile.place === "player-Mr. Scrabble" || tile.place === "bag",
  );
  if (!hasTilesLeft) {
    room.endGame(botPlayer.name);
    removeRoomById(room.roomId);
    return;
  }

  for (const tile of room.allLetters) {
    if (tile.place.startsWith("board")) tile.confirmed = true;
  }
  room.broadcast({ type: "update-board", board: buildBoard(room.allLetters) });
  const nextPlayer = getNextPlayer(botPlayer.name, room.players);
  room.broadcast({ type: "turn", player: nextPlayer });
  room.playerInTurn = nextPlayer;
  room.fillLetters(botPlayer);
  if (nextPlayer === "Mr. Scrabble") bot_turn(room);
  return scoredMoves.map(({ word }) => word);
}

module.exports = { bot_turn, letters_to_string };
