const BOARD_SIZE = require("./layout").length;
const CENTER_CELL = Math.floor(BOARD_SIZE / 2);
const RACK_SIZE = 7;
const BINGO_BONUS = 50;
const BOT_NAME = {
  en_GB: { easy: "Casual Clay", medium: "Okay Owen", hard: "Ruthless Ruth" },
  nl_NL: { easy: "Blunderende Bas", medium: "Handige Henk", hard: "Meester Max" },
  hu_HU: { easy: "Kezdő Kálmán", medium: "Fifikás Feri", hard: "Betűbűvész Bence" },
};

module.exports = { BOARD_SIZE, CENTER_CELL, RACK_SIZE, BINGO_BONUS, BOT_NAME };
