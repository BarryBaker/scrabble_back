const games = { schema: "scrabble", name: "games" };
const participants = { schema: "scrabble", name: "game_participants" };
const users = { schema: "scrabble", name: "users" };

exports.up = (pgm) => {
  pgm.createTable(games, {
    id: { type: "uuid", primaryKey: true },
    mode: { type: "text", notNull: true },
    language: { type: "text", notNull: true },
    required_players: { type: "bigint", notNull: true },
    status: { type: "text", notNull: true },
    created_at: { type: "timestamptz", notNull: true },
    started_at: { type: "timestamptz" },
    ended_at: { type: "timestamptz" },
    abandoned_by: { type: "text" },
    result: { type: "jsonb", check: "jsonb_typeof(result) = 'object'" },
  });
  pgm.addConstraint(games, "games_status_matches_lifecycle", {
    check: `(status = 'created' AND started_at IS NULL AND ended_at IS NULL)
      OR (status = 'started' AND started_at IS NOT NULL AND ended_at IS NULL)
      OR (status = 'ended' AND ended_at IS NOT NULL)`,
  });

  pgm.createTable(participants, {
    id: { type: "integer", primaryKey: true, sequenceGenerated: { precedence: "ALWAYS" } },
    game_id: { type: "uuid", references: games, notNull: true },
    user_id: { type: "integer", references: users, onDelete: "SET NULL" },
    display_name: { type: "text", notNull: true },
    joined_at: { type: "timestamptz", notNull: true },
    left_at: { type: "timestamptz" },
    final_score: { type: "integer" },
  });
  pgm.createIndex(participants, "game_id");
};

exports.down = (pgm) => {
  pgm.dropTable(participants);
  pgm.dropTable(games);
};
