const { dawgHelper} = require("../DAWGHelper");
const { alphabet_en_GB, letters_en_GB,alphabet_nl_NL, letters_nl_NL } = require("../letters");

dawgHelper.initialize();

function letters_to_string(letters) {
  return letters.map((l) => l.letter).join("");
}

function extend_left(
  row,
  col,
  prefix_length,
  rack,
  valid_letters_at_interfering,
  
) {
  const results = [];
  const seen = new Set();
  function recurse(row, col, prefix, rackArr) {
    const nextLetters =
      dawgHelper.getPossibleNextLetters(letters_to_string(prefix)) || [];
    for (let i = 0; i < rackArr.length; i++) {
      const letter = rackArr[i];
      const newRack = rackArr.slice(0, i).concat(rackArr.slice(i + 1));
      // If this rack slot is a blank (empty string), try all letters
      if (letter.isWild) {
        for (const sub of alphabet_en_GB) {
          if (
            !nextLetters.includes(sub) ||
            (valid_letters_at_interfering.has(`${row},${col}`) &&
              !valid_letters_at_interfering.get(`${row},${col}`).includes(sub))
          )
            continue;

          letter.letter = sub;
          const entry = letters_en_GB.find((x) => x.letter === sub) || {};
          letter.points = entry.points || null;
          const newPrefix = prefix.concat(letter);
          if (newPrefix.length === prefix_length) {
            const new_word = newPrefix.map((c) => ({ ...c }));

            for (let idx = 0; idx < new_word.length; idx++) {
              const chObj = new_word[idx];
              chObj.row = row;
              chObj.col = col + idx;
              chObj.place = `board-${chObj.row}-${chObj.col}`;
            }
            const key = newPrefix.map((c) => c.letter).join("");
            if (seen.has(key)) continue;
            seen.add(key);
            results.push([newPrefix, newRack]);
            continue;
          }
          recurse(row, col + 1, newPrefix, newRack);
        }
      } else {
        if (
          !nextLetters.includes(letter.letter) ||
          (valid_letters_at_interfering.has(`${row},${col}`) &&
            !valid_letters_at_interfering
              .get(`${row},${col}`)
              .includes(letter.letter))
        )
          continue;

        const newPrefix = prefix.concat(letter);
        if (newPrefix.length === prefix_length) {
          const new_word = newPrefix.map((c) => ({ ...c }));

          for (let idx = 0; idx < new_word.length; idx++) {
            const chObj = new_word[idx];
            chObj.row = row;
            chObj.col = col + idx;
            chObj.place = `board-${chObj.row}-${chObj.col}`;
          }
          const key = newPrefix.map((c) => c.letter).join("");
          if (seen.has(key)) continue;
          seen.add(key);
          results.push([newPrefix, newRack]);
          continue;
        }
        recurse(row, col + 1, newPrefix, newRack);
      }
    }
  }
  recurse(row, col - prefix_length, [], rack);
  return results;
}

module.exports = {
  extend_left,
};
