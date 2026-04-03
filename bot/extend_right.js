const { dawgHelper } = require("../DAWGHelper");
const { dawgHelperNL } = require("../DAWGHelper_NL");
const {
  alphabet_en_GB,
  letters_en_GB,
  alphabet_nl_NL,
  letters_nl_NL,
} = require("../letters");

dawgHelper.initialize();
dawgHelperNL.initialize();

function letters_to_string(letters) {
  return letters.map((l) => l.letter).join("");
}

function extend_right(
  row,
  col,
  rack,
  board,
  prefix,
  valid_letters_at_interfering,
  transposed = false,
  activeDawgHelper,
  alphabet,
  letters,
) {
  const results = [];
  const seen = new Set();
  const prefix_length = prefix.length;

  function prefixIncludesAnchor(prefixArr) {
    return prefixArr.some(
      (letterObj) => letterObj.row === row && letterObj.col === col,
    );
  }

  function addWord(word) {
    // console.log("adding", word.map((l) => l.letter).join(""));
    // let arr;
    // copy objects so we don't mutate original letter objects elsewhere
    const new_word = word.map((c) => ({ ...c }));

    for (let idx = 0; idx < new_word.length; idx++) {
      const chObj = new_word[idx];
      transposed ? (chObj.row = col - prefix_length + idx) : (chObj.row = row);
      transposed ? (chObj.col = row) : (chObj.col = col - prefix_length + idx);
      chObj.place = `board-${chObj.row}-${chObj.col}`;
    }

    const key = new_word.map((c) => c.letter).join("");
    if (seen.has(key)) return;
    seen.add(key);
    results.push(new_word);
  }

  function recurse(row, col, prefix, rackArr) {
    // console.log(row, col, prefix.map((l) => l.letter).join(""));
    const boardLetter = board[row]?.[col];
    // console.log(boardLetter);
    if (boardLetter && boardLetter.id !== null) {
      const letter = {
        id: boardLetter.id,
        letter: boardLetter.letter,
        points: boardLetter.points,
        confirmed: boardLetter.confirmed,
        row,
        col,
      };
      const newPrefix = prefix.concat(letter);
      if (col < 14) {
        recurse(row, col + 1, newPrefix, rackArr);
      } else {
        if (
          activeDawgHelper.isValidWord(letters_to_string(newPrefix)) &&
          prefixIncludesAnchor(newPrefix)
        )
          addWord(newPrefix);
      }
      return;
    }

    // if (activeDawgHelper.isValidWord(letters_to_string(prefix))) {
    //   console.log("a", prefixIncludesAnchor(prefix));
    //   console.log(prefix);
    // }
    if (
      activeDawgHelper.isValidWord(letters_to_string(prefix)) &&
      prefixIncludesAnchor(prefix)
    )
      addWord(prefix);

    const nextLetters =
      activeDawgHelper.getPossibleNextLetters(letters_to_string(prefix)) || [];

    for (let i = 0; i < rackArr.length; i++) {
      // const letter = rackArr[i];
      const letter = { ...rackArr[i], row, col };
      const newRack = rackArr.slice(0, i).concat(rackArr.slice(i + 1));
      // If this rack slot is a blank (empty string), try all letters
      if (letter.isWild) {
        for (const sub of alphabet) {
          if (
            !nextLetters.includes(sub) ||
            (valid_letters_at_interfering.has(`${row},${col}`) &&
              !valid_letters_at_interfering.get(`${row},${col}`).includes(sub))
          )
            continue;

          letter.letter = sub;
          const entry = letters.find((x) => x.letter === sub) || {};
          letter.points = entry.points || null;

          const newPrefix = prefix.concat(letter);
          // const nextCol = col - prefix_length + newPrefix.length + 1; // column after last placed letter
          const nextCellOccupied =
            col < 14 &&
            board[row] &&
            board[row][col + 1] &&
            board[row][col + 1].id !== null;
          // if (dawgHelper.isValidWord(letters_to_string(newPrefix)))
          //   console.log();
          if (
            activeDawgHelper.isValidWord(letters_to_string(newPrefix)) &&
            !nextCellOccupied
          )
            addWord(newPrefix);
          if (col < 14) {
            recurse(row, col + 1, newPrefix, newRack);
          }
        }
      } else {
        // console.log(nextLetters, letter);
        if (
          !nextLetters.includes(letter.letter) ||
          (valid_letters_at_interfering.has(`${row},${col}`) &&
            !valid_letters_at_interfering
              .get(`${row},${col}`)
              .includes(letter.letter))
        )
          continue;
        const newPrefix = prefix.concat(letter);
        // const nextCol = col - prefix_length + newPrefix.length + 1; // column after last placed letter
        const nextCellOccupied =
          col < 14 &&
          board[row] &&
          board[row][col + 1] &&
          board[row][col + 1].id !== null;
        if (
          activeDawgHelper.isValidWord(letters_to_string(newPrefix)) &&
          !nextCellOccupied
        )
          addWord(newPrefix);
        if (col < 14) {
          recurse(row, col + 1, newPrefix, newRack);
        }
      }
    }
  }
  recurse(row, col, prefix, rack);
  return results;
}

module.exports = {
  extend_right,
};
