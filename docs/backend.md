# Backend structure

`server.js` starts Express and attaches a WebSocket server to the same HTTP
listener. The wiring lives there, much as route setup does in a Flask app.
`GET /rooms` and the WebSocket `rooms` message read the same in-memory lobby.
They retain the frontend's room terminology. Each lobby entry is a waiting
`Game` in the same store as active games. The exported `createServer()` gives
callers an isolated server and game store.

| Location | Responsibility |
| --- | --- |
| `src/websocket/connection.js` | Parse incoming JSON, report message errors, and send packets to open sockets. |
| `src/websocket/users.js` | Assign each connection a guest username and expose public identity fields. |
| `src/game/service.js` | Seat players, run the game lifecycle, manage connections and reconnects, and dispatch game actions and bot turns. |
| `src/game/store.js` | Create games with UUIDs and display labels, look up games, and list waiting games. |
| `src/game/game.js` | Own one game's players, racks, bag, pending and confirmed tiles, scores, and turn state. Send updates through the callback supplied by the game service. |
| `src/game/turn-words.js` | Find words that use the pending tiles and enforce the board layout rules. |
| `src/game/board.js`, `layout.js`, `score.js` | Build the frontend board, define premium squares, and calculate word scores. |
| `src/bot/index.js` | Take one bot action, delegating candidate search and selection to the other modules in `src/bot/`. |
| `src/languages/index.js` | Register playable locales, their tile distributions, word rules, and bot indexes. |
| `src/accounts/service.js` | Validate signup and login, hash passwords with scrypt, and issue and revoke session tokens. |
| `db/` and `migrations/` | PostgreSQL configuration, read/write checks, and startup migrations. |

## Connection identity

The server gives each new guest the lowest free `Player N` using the names of
connected users and current seats. PostgreSQL reserves that pattern for guests,
so opening a connection uses only in-memory state. A disconnected player's
name stays reserved while their seat is active.

A custom guest screen name is checked case-insensitively against other
connections, live seats, and the PostgreSQL username index. A successful create
or join updates the connection's name and sends `user-updated`. Leaving the field
blank reuses the current name. A name conflict sends `room-error`. A player who
tries to join a table where they already have a seat gets `You are already in
this table.` The frontend shows these messages in its message bubble.

`connection-success.user` provides the initial identity. The Vue header updates
it on `user-updated` and `auth-success`. Registered players use their account
username and skip the screen-name field when joining a game.

The frontend sends `sign-up` with `username`, `password`, and `confirmPassword`.
PostgreSQL defaults the new account's `default_language` to English (`en_GB`)
for future use. Players choose game languages independently of their account.
The frontend sends `log-in` with `username` and `password`, and `log-out` to
return to a guest identity. Account operations reply with `auth-success` or
`auth-error`, along with the action that completed.

The browser saves the session token for the current tab and sends it in
`resume-session` before trying to reconnect to a game. Resumption tokens expire
after seven days, on logout, or when the server restarts. The account ID stays
server-side. Seats keep the identity and display name they joined with, which
keeps rack ownership, score keys, and active turns intact. The WebSocket
`registered` message acknowledges a waiting seat.

## Follow a game from the lobby

1. A socket connects and receives `connection-success` and `rooms`.
   Multiplayer `create-game` allocates a UUID, labels the game
   `Room {number of existing games + 1}`, and seats the creator. It
   publishes the game in the lobby with status `waiting`. When the required
   number of players is seated, that same game becomes `active`, deals racks,
   sends `new-player` and `start-game`, then announces the active player,
   board, and scores. The frontend stores the UUID in its existing `roomId`
   field. Display labels can repeat as games close. Solo play seats the
   human and the bot named for the selected language and difficulty, then starts
   immediately. Bot names are reserved for computer opponents.
2. The active player sends `update-board-cell` to stage a rack tile. The game
   service checks the socket's seat and active turn. The game checks the
   square, rack tile, and any wildcard substitution, then sends the new board
   and private racks. `cancel-turn` returns the pending tiles to the rack.
3. On `turn`, `Game.submitTurn()` checks the board geometry and passes the
   affected spellings and tile counts to Hunspell and the locale's word rules.
   The same game waits for that result before accepting edits or another
   submission. An invalid move returns its tiles to the rack. An empty
   submission passes the turn.
4. On an accepted move, `Game.commitTurn()` applies the base score and the
   seven-tile bonus, sends `lastpacked` and scores, and confirms the board.
   If the current player has emptied their rack and the bag is empty, the game
   settles the remaining rack points and sends `end-game`. Otherwise it
   announces the next player and refills the outgoing player's rack.
5. When it is the bot's turn, the game service calls `playBotTurn()`. The
   search uses the game locale's index with the board and rack. Easy can pick
   any candidate, medium picks from candidates at or above the average score,
   and hard picks the highest-scoring candidate. The selected move goes through
   the same `commitTurn()`. The bot also uses the shared exchange and surrender
   methods. Hungarian bot scoring includes perpendicular words and its
   candidate ranking includes the seven-tile bonus. English and Dutch bot
   scoring still uses the main word, with the seven-tile bonus applied at commit.

During a running game, a disconnected player has 30 minutes by default to
reconnect. Set `reconnectTimeoutMs` in `createServer` or `createGameService`
to change that interval. Reconnecting clears the timer and sends `start-game`
and the current game state to the replacement socket. Closing the previous
socket leaves the replacement seat intact. The server sends `room-canceled`
and removes the game when a reconnect timer expires or a player sends
`leave-room` during play.
Leaving or disconnecting from a waiting game frees the seat immediately, and
the last departure removes the game. A finished game releases every seat so
the same connections can join again with their existing identities.

Each `[game]` console event is followed by a JSON object. Timestamps are
UTC strings in ISO 8601 format. A guest's `playerId` is `null`.

- `created` records `gameId`, `mode`, `language`, `requiredPlayers`, and
  `timestamp`.
- `joined` records `gameId`, `playerId`, `playerName`, and `timestamp` when a
  human player takes a seat, including the creator. Reconnecting preserves
  the player's seat.
- `left` records `gameId`, `playerName`, and `timestamp` when a player departs
  a waiting table, explicitly leaves a running game, or reaches the end of
  the reconnect window.
- `started` records `gameId` and `timestamp` when play begins.
- `ended` records `gameId` and `timestamp`. A normal finish also records the
  final `scores` by player name.

## Behavior changes in the refactor

- Malformed messages produce an `error` packet. Stale game IDs, mismatched player
  claims, actions from the wrong turn, invalid coordinates, and tile IDs
  outside the active rack leave game state intact.
- A socket has one seat at a time. Each game admits a registered account ID
  once. Full games refuse joins.
- Exchanging tiles sends the replacement rack once. `shuffle` still sends a
  shuffled rack without advancing the turn.
- A bot left alone after a surrender keeps playing while it has legal moves
  and ends the game when it runs out of moves. This also handles a surrender
  sent while the bag still has tiles.
- Guests reconnect using the game UUID and the private `guestToken` delivered
  to their socket in `new-player`. The browser saves it with the active room.
  Registered seats reconnect using the account ID verified on the new socket.

The existing opening rule is horizontal from the center square. Later moves
must put every pending tile into one straight word that includes a confirmed
tile. Those rules and the current wildcard point values are preserved.

## Live state and PostgreSQL

Keep live games in memory for a single backend instance while restart recovery
is optional. That gives tile placement and board broadcasts a synchronous path
and keeps PostgreSQL independent of guest play. A restart loses active games,
and several backend instances would each have their own room list. Reconnect
currently works only while the original game survives on its backend process.

When the server has a database connection configured, it runs pending
migrations before opening its ports. The `scrabble.users` table currently
stores the account ID, unique username, password hash, and default language.
The server records game history in `scrabble.games` and
`scrabble.game_participants`. Each join creates a participant row, including
the creator and the solo bot. Reconnecting retains the same row. Waiting
departures close the player's row, and game endings close any remaining rows.
For games that started, the game result and participant scores reflect the
final scores or the standings at abandonment. Live board state and session
tokens are held in memory.

History writes run in order for each game. A failed write is logged and
dependent writes for that game stop. Live play continues, so a failed write
or process restart can leave an incomplete history.

1. **Track visits and game activity.** Give each visit a session ID and allow
   a nullable account reference so guests can use the same flow as registered
   users. Record events such as game creation and game start after the game
   service accepts those transitions. A minimal event has a session ID, an
   event type, a timestamp, and a game UUID when applicable.
   Decide retention and which events matter before designing the migration.
2. **Record moves when needed.** Use the existing game and participant IDs to
   associate moves with a turn number, action, placed tiles, and score.
3. **Add restart recovery when it is needed.** Persist a versioned snapshot
   after a committed action, including board, rack ownership, bag order, scores,
   and whose turn is next. Store the snapshot and move in the same transaction
   and publish the update after it commits. Restore sockets by matching a
   session credential to a seat. If multiple processes serve games, give each
   game one writer or use version checks so two workers cannot commit the same
   turn.

## Verify changes

Run `npm test` with Hunspell on the path. The bot tests cover difficulty
selection, Hungarian multi-character tiles, crosswords, and fallback actions.
The game service tests drive the same WebSocket message handlers as the live
server. They cover creator seating, guest and registered names, waiting-game
cleanup, game start, turn validation, reconnect, exchange, shuffle,
cancellation, and final scoring.
