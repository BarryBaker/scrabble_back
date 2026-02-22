const { buildBoard } = require("../gameTools");
const { validateWords } = require("../hunspell");
const { gather_words } = require("../websocket/turnUtils");
const { surrender } = require("../websocket/surrender");
const { changeLetters } = require("../websocket/changeLetters");
const { dawgHelper } = require("../DAWGHelper");
const { alphabet_en_GB, letters_en_GB } = require("../letters");
const { extend_right } = require("./extend_right");
const { extend_left } = require("./extend_left");
const { getNextPlayer, remainingLetters } = require("../utils");
const {
  find_anchor_cells,
  find_interfering_cells,
  find_valid_letters_for_interfering_cells,
  build_left_prefix,
  count_empty_left,
} = require("./utils");
const { calculateScore } = require("../calcScore");
// const dawg = new DAWGHelper();
dawgHelper.initialize();
console.log(dawgHelper.isValidWord("aa"));
function letters_to_string(letters) {
  return letters.map((l) => l.letter).join("");
}

function bot_turn(room) {
  const board = buildBoard(room.allLetters);
  // console.log(board);
  const converted_board = board.map((row) =>
    row.map((cell) => cell.letter || ""),
  );

  const botPlayer = room.players.find((p) => p.name === "bot");

  const transposed_board = board[0].map((_, colIndex) =>
    board.map((row) => row[colIndex]),
  );
  const converted_transposed_board = transposed_board.map((row) =>
    row.map((cell) => cell.letter || ""),
  );
  // console.log(transposed_board);
  const rack_letters = room.allLetters.filter(
    (letter) => letter.place === `player-bot`,
  );
  // console.log(rack_letters);
  const isBoardEmpty = board.every((row) =>
    row.every((cell) => cell.id === null),
  );
  const anchors = find_anchor_cells(converted_board);
  const interfering = find_interfering_cells(converted_board);
  const valid_letters_at_interfering = find_valid_letters_for_interfering_cells(
    converted_board,
    interfering,
    alphabet_en_GB,
    dawgHelper,
  );
  const anchors_vertical = find_anchor_cells(converted_transposed_board);
  const interfering_vertical = find_interfering_cells(
    converted_transposed_board,
  );
  const valid_letters_at_interfering_vertical =
    find_valid_letters_for_interfering_cells(
      converted_transposed_board,
      interfering_vertical,
      alphabet_en_GB,
      dawgHelper,
    );
  console.log(
    valid_letters_at_interfering,
    valid_letters_at_interfering_vertical,
  );
  // console.log(
  //   anchors_vertical,
  //   interfering_vertical,
  //   valid_letters_at_interfering_vertical,
  // );
  let words;
  if (isBoardEmpty) {
    words = extend_right(
      7,
      7,
      rack_letters,
      board,
      [],
      valid_letters_at_interfering,
    );
  } else {
    const all_words = [];
    for (const [anchor_row, anchor_col] of anchors) {
      let limit = Math.min(
        count_empty_left(board, anchor_row, anchor_col),
        rack_letters.length,
      );
      const prefix = build_left_prefix(board, anchor_row, anchor_col);
      const anchor_words = extend_right(
        anchor_row,
        anchor_col,
        rack_letters,
        board,
        prefix,
        valid_letters_at_interfering,
      );
      all_words.push(...anchor_words);
      // Left extensions are handled in the extend_right function,
      if (limit > 0) {
        for (let i = 1; i <= limit; i++) {
          const left_prefixes = extend_left(
            anchor_row,
            anchor_col,
            i,
            rack_letters,
            valid_letters_at_interfering,
          );
          // console.log(left_prefixes);
          for (const [left_prefix, new_rack] of left_prefixes) {
            const extended_anchor_words = extend_right(
              anchor_row,
              anchor_col,
              new_rack,
              board,
              left_prefix,
              valid_letters_at_interfering,
            );
            all_words.push(...extended_anchor_words);
          }
        }
      }
    }
    for (const [anchor_row, anchor_col] of anchors_vertical) {
      let limit = Math.min(
        count_empty_left(transposed_board, anchor_row, anchor_col),
        rack_letters.length,
      );
      const prefix = build_left_prefix(
        transposed_board,
        anchor_row,
        anchor_col,
      );
      const anchor_words = extend_right(
        anchor_row,
        anchor_col,
        rack_letters,
        transposed_board,
        prefix,
        valid_letters_at_interfering_vertical,
        true,
      );
      all_words.push(...anchor_words);
      if (limit > 0) {
        for (let i = 1; i <= limit; i++) {
          const left_prefixes = extend_left(
            anchor_row,
            anchor_col,
            i,
            rack_letters,
            valid_letters_at_interfering_vertical,
          );
          // console.log(left_prefixes);
          for (const [left_prefix, new_rack] of left_prefixes) {
            const extended_anchor_words = extend_right(
              anchor_row,
              anchor_col,
              new_rack,
              transposed_board,
              left_prefix,
              valid_letters_at_interfering_vertical,
              true,
            );
            all_words.push(...extended_anchor_words);
          }
        }
      }
    }
    words = all_words;
    // console.log(words);
    if (words.length === 0) {
      if (
        room.allLetters.filter((letter) => letter.place === "bag").length === 0
      ) {
        surrender(room, botPlayer);
      } else {
        const nextplayer = getNextPlayer(botPlayer.name, room.players);
        room.broadcast({
          type: "turn",
          player: nextplayer,
        });
      }
      return;
    }
  }
  // console.log(words);
  const pointsArray = words.map((w) => calculateScore([w]));

  console.log(
    words.map((w) => ({
      word: w.map((letterObj) => letterObj.letter).join(""),
      score: pointsArray[words.indexOf(w)],
    })),
  );

  const maxPoints = Math.max(...pointsArray);
  const highest_word = words[pointsArray.findIndex((p) => p === maxPoints)];
  // console.log(highest_word);

  for (const letterObj of highest_word) {
    const matchIdx = room.allLetters.findIndex((t) => t.id === letterObj.id);
    if (matchIdx !== -1) {
      room.allLetters[matchIdx].place = letterObj.place;
      if (letterObj.isWild) {
        room.allLetters[matchIdx].letter = letterObj.letter;
        const entry =
          letters_en_GB.find((x) => x.letter === letterObj.letter) || {};
        room.allLetters[matchIdx].points = entry.points || 0;
      }
    }
  }

  const score = calculateScore([highest_word]);
  botPlayer.score += score;
  const unConfirmeLetters = room.allLetters.filter(
    (letter) => letter.place.startsWith("board") && !letter.confirmed,
  );
  if (unConfirmeLetters.length === 7) {
    botPlayer.score += 50;
  }

  room.lastPacked = [...unConfirmeLetters];
  room.broadcast({
    type: "lastpacked",
    lastPacked: room.lastPacked,
  });

  room.broadcast({
    type: "update-score",
    scores: room.players.reduce((acc, player) => {
      acc[player.name] = player.score;
      return acc;
    }, {}),
  });
  if (
    room.allLetters.filter((letter) => letter.place === `player-bot`).length ===
      0 &&
    room.allLetters.filter((letter) => letter.place === "bag").length === 0
  ) {
    room.endGame(botPlayer.name);
    // removeRoomById(rooms, room.roomId);
  } else {
    room.allLetters.forEach((letter) => {
      if (letter.place.startsWith("board")) {
        letter.confirmed = true;
      }
    });
    room.broadcast({
      type: "update-board",
      board: buildBoard(room.allLetters),
    });
    const nextplayer = getNextPlayer(botPlayer.name, room.players);
    room.broadcast({
      type: "turn",
      player: nextplayer,
    });
    room.fillLetters(botPlayer);
    return words; // return for callers/tests; behavior can be adapted later
  }
}
module.exports = {
  bot_turn,
  letters_to_string,
};
