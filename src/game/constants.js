const BOARD_SIZE = require("./layout").length;
const CENTER_CELL = Math.floor(BOARD_SIZE / 2);
const RACK_SIZE = 7;
const BINGO_BONUS = 50;
const BOT_NAME = "Mr. Scrabble";

module.exports = { BOARD_SIZE, CENTER_CELL, RACK_SIZE, BINGO_BONUS, BOT_NAME };
