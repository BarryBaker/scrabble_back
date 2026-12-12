const users = { schema: "scrabble", name: "users" };

exports.up = (pgm) => {
  pgm.alterColumn(users, "default_language", { default: "en_GB" });
};

exports.down = (pgm) => {
  pgm.alterColumn(users, "default_language", { default: null });
};
