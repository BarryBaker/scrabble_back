function createGameHistory(pool) {
  function createGame(game, player, timestamp) {
    return pool.query(`
      WITH created_game AS (
        INSERT INTO scrabble.games (id, mode, language, required_players, status, created_at)
        VALUES ($1, $2, $3, $4, 'created', $5)
        RETURNING id
      )
      INSERT INTO scrabble.game_participants (game_id, user_id, display_name, joined_at)
      SELECT id, $6, $7, $5 FROM created_game
    `, [
      game.id, game.mode, game.language, game.requiredPlayers, timestamp, player.userId, player.name,
    ]);
  }

  function joinGame(game, player, timestamp) {
    return pool.query(`
      INSERT INTO scrabble.game_participants (game_id, user_id, display_name, joined_at)
      VALUES ($1, $2, $3, $4)
    `, [game.id, player.userId, player.name, timestamp]);
  }

  function startGame(game, timestamp, botPlayer) {
    return pool.query(`
      WITH started_game AS (
        UPDATE scrabble.games
        SET status = 'started', started_at = $2
        WHERE id = $1 AND status = 'created'
        RETURNING id
      )
      INSERT INTO scrabble.game_participants (game_id, user_id, display_name, joined_at)
      SELECT id, NULL, $3::text, $2 FROM started_game WHERE $3 IS NOT NULL
    `, [game.id, timestamp, botPlayer?.name ?? null]);
  }

  function leaveGame(game, player, timestamp) {
    return pool.query(`
      UPDATE scrabble.game_participants
      SET left_at = $3
      WHERE game_id = $1 AND display_name = $2 AND left_at IS NULL
    `, [game.id, player.name, timestamp]);
  }

  function recordMove(gameId, { letters, score }) {
    return pool.query(`
      INSERT INTO scrabble.moves (game_id, letters, score)
      VALUES ($1, $2::jsonb, $3::jsonb)
    `, [gameId, JSON.stringify(letters), JSON.stringify(score)]);
  }

  function endGame(game, { timestamp, abandonedBy = null, result = null }) {
    return pool.query(`
      WITH ended_game AS (
        UPDATE scrabble.games
        SET status = 'ended', ended_at = $2, abandoned_by = $3, result = $4::jsonb
        WHERE id = $1 AND status IN ('created', 'started')
        RETURNING id
      )
      UPDATE scrabble.game_participants AS participant
      SET left_at = $2, final_score = ($4::jsonb ->> participant.display_name)::integer
      FROM ended_game
      WHERE participant.game_id = ended_game.id AND participant.left_at IS NULL
    `, [game.id, timestamp, abandonedBy, result]);
  }

  return { createGame, joinGame, startGame, leaveGame, recordMove, endGame };
}

module.exports = { createGameHistory };
