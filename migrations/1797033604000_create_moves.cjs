const moves = { schema: "scrabble", name: "moves" };
const games = { schema: "scrabble", name: "games" };

exports.up = (pgm) => {
  pgm.createTable(moves, {
    id: { type: "bigint", primaryKey: true, sequenceGenerated: { precedence: "ALWAYS" } },
    game_id: { type: "uuid", references: games, notNull: true },
    letters: { type: "jsonb", notNull: true, check: "jsonb_typeof(letters) = 'array'" },
    score: { type: "jsonb", notNull: true, check: "jsonb_typeof(score) = 'object'" },
  });
  pgm.createIndex(moves, ["game_id", "id"]);
};

exports.down = (pgm) => {
  pgm.dropTable(moves);
};
