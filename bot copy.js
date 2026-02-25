const { buildBoard } = require("./gameTools");
const { validateWords } = require("./hunspell");
const { gather_words } = require("./websocket/turnUtils");
const { surrender } = require("./websocket/surrender");
const { changeLetters } = require("./websocket/changeLetters");
const { dawgHelper } = require("./DAWGHelper");
const { alphabet_en_GB, letters_en_GB } = require("./letters");

const { getNextPlayer, remainingLetters } = require("./utils");
const { calculateScore } = require("./calcScore");
// const dawg = new DAWGHelper();
dawgHelper.initialize();
function bot_turn(room) {
  // console.log(dawgHelper.isValidWord("HELLO"));
  // console.log(dawgHelper.getPossibleNextLetters("SCRABBL"));
  // console.log(dawgHelper.getPossibleNextLetters(""));

  const board = buildBoard(room.allLetters);
  const botPlayer = room.players.find((p) => p.name === "bot");
  // console.log(room.allLetters);

  const convverted_board = board.map((row) =>
    row.map((cell) => cell.letter || ""),
  );

  const transposed_board = convverted_board[0].map((_, colIndex) =>
    convverted_board.map((row) => row[colIndex]),
  );

  const rack_letters = room.allLetters
    .filter((letter) => letter.place === `player-bot`)
    .map((l) => l.letter || "");

  // If board is completely empty (bot starts the game), generate all words
  // that can be formed from the rack using the DAWG. This is a simple
  // recursive generator that uses dawgHelper.getPossibleNextLetters and
  // dawgHelper.isValidWord.
  function generateRackWords(rack) {
    const results = [];
    const seen = new Set();

    function addWord(word) {
      if (seen.has(word)) return;
      seen.add(word);
      const obj = word.split("").map((ch, idx) => {
        const entry = letters_en_GB.find((x) => x.letter === ch) || {};
        const points = entry.points || 0;
        return { letter: ch, points, row: 7, col: 7 + idx };
      });
      results.push({
        word: obj,
        points: obj.reduce((sum, l) => sum + l.points, 0),
      });
    }

    function recurse(prefix, rackArr) {
      const nextLetters = dawgHelper.getPossibleNextLetters(prefix) || [];
      for (let i = 0; i < rackArr.length; i++) {
        const letter = rackArr[i];
        const newRack = rackArr.slice(0, i).concat(rackArr.slice(i + 1));
        // If this rack slot is a blank (empty string), try all letters
        if (letter === "") {
          for (const sub of alphabet_en_GB) {
            if (!nextLetters.includes(sub)) continue;
            const newPrefix = prefix + sub;
            if (dawgHelper.isValidWord(newPrefix)) addWord(newPrefix);
            recurse(newPrefix, newRack);
          }
        } else {
          if (!nextLetters.includes(letter)) continue;
          const newPrefix = prefix + letter;
          if (dawgHelper.isValidWord(newPrefix)) addWord(newPrefix);
          recurse(newPrefix, newRack);
        }
      }
    }

    // Start by trying every letter in the rack as the first letter
    for (let i = 0; i < rack.length; i++) {
      const letter = rack[i];
      const remaining = rack.slice(0, i).concat(rack.slice(i + 1));
      if (letter === "") {
        for (const sub of alphabet_en_GB) {
          const prefix = sub;
          if (dawgHelper.isValidWord(prefix)) addWord(prefix);
          recurse(prefix, remaining);
        }
      } else {
        const prefix = letter;
        if (dawgHelper.isValidWord(prefix)) addWord(prefix);
        recurse(prefix, remaining);
      }
    }
    return results;
  }

  const isBoardEmpty = convverted_board.every((row) =>
    row.every((cell) => cell === ""),
  );
  // console.log(rack_letters);

  if (isBoardEmpty) {
    const words = generateRackWords(rack_letters);
    const maxPoints = Math.max(...words.map((w) => w.points));
    const highest_word = words.find((w) => w.points === maxPoints).word;
    // Place the highest word onto the board by updating room.allLetters
    // For each letter in highest_word, find a matching tile in room.allLetters
    // that belongs to the bot (place === 'player-bot') and set its place to
    // `board-{row}-{col}`. Choose the first matching tile for duplicates.
    for (const letterObj of highest_word) {
      const matchIdx = room.allLetters.findIndex(
        (t) => t.place === "player-bot" && t.letter === letterObj.letter,
      );
      if (matchIdx !== -1) {
        const newPlace = `board-${letterObj.row}-${letterObj.col}`;
        room.allLetters[matchIdx].place = newPlace;
      }
    }
    console.log("Placed highest word on board (room.allLetters updated).");
    console.log(highest_word);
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
    return words; // return for callers/tests; behavior can be adapted later
  }

  // console.log(convverted_board, transposed_board, rack_letters);
}
module.exports = {
  bot_turn,
};
