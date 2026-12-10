// console.log(dawgHelper.isValidWord("HELLO"));
// console.log(dawgHelper.getPossibleNextLetters("SCRABBL"));
// console.log(dawgHelper.getPossibleNextLetters(""));

// const { dawgHelper } = require("../DAWGHelper");
// const { dawgHelperNL } = require("../DAWGHelper_NL");

// dawgHelper.initialize();
// dawgHelperNL.initialize();
function find_anchor_cells(
  converted_board, rows = 15, cols = 15, includePerpendicular = false,
) {
  /**
   * Find all horizontal anchor cells on the board.
   * Anchors are empty cells next to a board letter. Include perpendicular
   * neighbors to find plays that connect only through another word.
   *
   * @param {Array<Array<string>>} converted_board - 2D array representing the current board state
   * @param {number} rows - Number of rows (default 15 for Scrabble)
   * @param {number} cols - Number of columns (default 15 for Scrabble)
   * @returns {Array<Array<number>>} Array of [row, col] coordinates of all anchor cells
   */
  const directions = [[0, -1], [0, 1]];
  if (includePerpendicular) directions.push([-1, 0], [1, 0]);
  const anchor_cells = [];
  const seen = new Set();

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      // Check if current cell is empty
      if (
        converted_board[row][col] === "" ||
        converted_board[row][col] === null
      ) {
        const key = `${row},${col}`;
        if (!seen.has(key)) {
          for (const [dr, dc] of directions) {
            const new_row = row + dr;
            const new_col = col + dc;

            // Check if neighbor is within bounds
            if (
              new_row >= 0 &&
              new_row < rows &&
              new_col >= 0 &&
              new_col < cols
            ) {
              // Check if neighbor has a board letter
              if (
                converted_board[new_row][new_col] !== "" &&
                converted_board[new_row][new_col] !== null
              ) {
                anchor_cells.push([row, col]);
                seen.add(key);
                break; // Found an anchor, no need to check other directions
              }
            }
          }
        }
      }
    }
  }

  return anchor_cells;
}

function find_interfering_cells(
  converted_board, rows = 15, cols = 15, includeEmptyRows = false,
) {
  /**
   * These empty cells have a neighbor above or below, so placing a tile
   * there must form a word in the perpendicular direction.
   *
   * @param {Array<Array<string>>} converted_board - 2D array representing the current board state
   * @param {number} rows - Number of rows (default 15 for Scrabble)
   * @param {number} cols - Number of columns (default 15 for Scrabble)
   * @returns {Array<Array<number>>} Array of [row, col] coordinates of interfering cells
   */
  const interfering_cells = [];

  for (let row = 0; row < rows; row++) {
    // First, check if this row has any board letters
    const row_has_letters = converted_board[row].some(
      (cell) => cell !== "" && cell !== null,
    );

    if (!includeEmptyRows && !row_has_letters) {
      continue; // Skip rows with no board letters
    }

    for (let col = 0; col < cols; col++) {
      // Check if current cell is empty
      if (
        converted_board[row][col] === "" ||
        converted_board[row][col] === null
      ) {
        // Check up and down neighbors
        const directions = [
          [-1, 0], // up
          [1, 0], // down
        ];

        for (const [dr, dc] of directions) {
          const new_row = row + dr;
          const new_col = col + dc;

          // Check if neighbor is within bounds and occupied
          if (
            new_row >= 0 &&
            new_row < rows &&
            new_col >= 0 &&
            new_col < cols
          ) {
            if (
              converted_board[new_row][new_col] !== "" &&
              converted_board[new_row][new_col] !== null
            ) {
              interfering_cells.push([row, col]);
              break; // Found a vertical neighbor, no need to check further
            }
          }
        }
      }
    }
  }

  return interfering_cells;
}

function find_valid_letters_for_interfering_cells(
  converted_board,
  interfering_cells,
  alphabet,
  dawgHelper,
  rows = 15,
) {
  /**
   * Find valid letters that can be placed at each interfering cell.
   * A letter is valid if it forms a valid word when combined with adjacent board letters.
   *
   * @param {Array<Array<string>>} converted_board - 2D array representing the board state
   * @param {Array<Array<number>>} interfering_cells - Array of [row, col] coordinates of interfering cells
   * @param {Array<string>} alphabet - Tile labels
   * @param {Object} dawgHelper - DAWG helper object for word validation
   * @param {number} rows - Number of rows (default 15)
   * @returns {Map} Map with string keys of the form "row,col" to valid letters: .get("row,col") => ["A", "B", ...]
   */
  const validLetters = new Map();
  for (const [row, col] of interfering_cells) {
    let before = "";
    for (let r = row - 1; r >= 0 && converted_board[r][col]; r--) {
      before = converted_board[r][col] + before;
    }
    let after = "";
    for (let r = row + 1; r < rows && converted_board[r][col]; r++) {
      after += converted_board[r][col];
    }
    validLetters.set(`${row},${col}`, alphabet.filter((tile) =>
      dawgHelper.isValidWord(before + tile + after),
    ));
  }
  return validLetters;
}

function build_left_prefix(board, anchor_row, anchor_col) {
  /**
   * Build a prefix array from consecutive occupied cells to the left of an anchor cell.
   * Occupied means the cell object has a non-null id.
   *
   * @param {Array<Array<Object>>} board - 2D array of cell objects with id, letter, points, confirmed
   * @param {number} anchor_row - Row of the anchor cell
   * @param {number} anchor_col - Column of the anchor cell
   * @returns {Array<Object>} Prefix array of board letters in format: { id, letter, points, confirmed, row, col }
   */
  const prefix = [];

  // Scan left from anchor_col - 1
  for (let col = anchor_col - 1; col >= 0; col--) {
    const cell = board[anchor_row][col];

    // Check if occupied (id is not null/undefined)
    if (cell.id !== null && cell.id !== undefined) {
      const boardLetter = {
        id: cell.id,
        letter: cell.letter,
        points: cell.points,
        confirmed: cell.confirmed,
        // row: anchor_row,
        // col: col,
      };
      prefix.unshift(boardLetter); // prepend to keep left-to-right order
    } else {
      // Stop at first empty cell
      break;
    }
  }

  return prefix;
}

function count_empty_left(board, anchor_row, anchor_col) {
  /**
   * Count consecutive empty cells to the LEFT starting at the anchor cell
   * (including the anchor cell itself). An empty cell is identified by
   * `cell.id === null` or `cell.id === undefined`.
   *
   * @param {Array<Array<Object>>} board - 2D array of cell objects
   * @param {number} anchor_row - Row of the anchor cell
   * @param {number} anchor_col - Column of the anchor cell
   * @returns {number} Number of consecutive empty cells to the left (including anchor)
   */
  let count = 0;
  let to_edge = false;
  for (let col = anchor_col; col >= 0; col--) {
    const cell = board[anchor_row][col];
    if (cell.id === null || cell.id === undefined) {
      count += 1;
      if (col === 0) {
        to_edge = true;
      }
    } else {
      break;
    }
  }
  if (to_edge) {
    return count - 1; // If we reached the edge, the anchor cell itself can't be used as a starting point
  }
  return count - 2; // Subtract 2 to exclude the anchor cell and the first occupied cell to the left
}
module.exports = {
  find_anchor_cells,
  find_interfering_cells,
  find_valid_letters_for_interfering_cells,
  build_left_prefix,
  count_empty_left,
};
