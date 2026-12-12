const users = { schema: "scrabble", name: "users" };

exports.up = (pgm) => {
  pgm.createTable(users, {
    id: { type: "integer", primaryKey: true, sequenceGenerated: { precedence: "ALWAYS" } },
    username: { type: "text", notNull: true },
    password_hash: { type: "text", notNull: true },
    default_language: { type: "text", notNull: true },
  });
  pgm.sql("CREATE UNIQUE INDEX users_username_lower_key ON scrabble.users (lower(username))");
};

exports.down = (pgm) => {
  pgm.dropTable(users);
};
