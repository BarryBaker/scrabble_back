exports.up = (pgm) => {
  pgm.createSchema("scrabble");
};

exports.down = (pgm) => {
  pgm.dropSchema("scrabble");
};
