const { randomUUID } = require("node:crypto");
const { playBotTurn } = require("../bot");
const { DEFAULT_LANGUAGE, hasLanguage } = require("../languages");
const { bindSocket, send } = require("../websocket/connection");
const {
  createGuest,
  isDefaultGuestName,
  isReservedBotName,
  nameKey,
  publicUser,
} = require("../websocket/users");
const { GameStore } = require("./store");

const ACCOUNT_ACTIONS = new Set([
  "sign-up",
  "log-in",
  "log-out",
  "resume-session",
  "update-account",
]);

const GAME_ID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const GAME_ACTIONS = new Map([
  ["update-board-cell", (game, player, data) => game.placeTile(player, data)],
  ["cancel-turn", (game, player) => game.packBackLetters(player.name)],
  ["turn", (game, player) => game.submitTurn(player)],
  ["change-all-letters", (game, player) => game.exchangeLetters(player)],
  ["shuffle", (game, player) => game.shuffleRack(player)],
  ["surrender", (game, player) => game.surrender(player)],
]);

function registeredUser(account) {
  const username =
    typeof account?.username === "string" ? account.username.trim() : "";
  if (typeof account?.id === "string" && account.id.trim() && username) {
    return { type: "registered", id: account.id, username };
  }
}

function createGameService({
  accounts,
  history,
  onError = console.error,
  reconnectTimeoutMs = 30 * 60 * 1000,
  resolveRegisteredUser,
} = {}) {
  const games = new GameStore(
    (player, message) => send(player.ws, message),
    history ? recordMove : undefined,
  );
  const connections = new Map();
  const pendingNames = new Set();
  const pendingAccountUpdates = new Set();
  const reconnectTimers = new Map();
  const historyWrites = new WeakMap();

  function recordHistory(game, write) {
    if (!history) return;
    const { id, mode, language, requiredPlayers } = game;
    const previous = historyWrites.get(game) ?? Promise.resolve();
    // Dependent writes wait for this game's previous transitions to succeed.
    const pending = previous.then(async () => {
      try {
        await write({ id, mode, language, requiredPlayers });
      } catch (error) {
        onError(
          new Error(`Could not record history for game ${id}.`, {
            cause: error,
          }),
        );
        throw error;
      }
    });
    historyWrites.set(game, pending);
    void pending.catch(() => {});
  }

  function recordMove(game, move) {
    recordHistory(game, ({ id }) => history.recordMove(id, move));
  }

  function participant({ name, user }) {
    return { name, userId: user?.id ?? null };
  }

  function* occupiedNames(exceptConnection, exceptAccountId) {
    for (const connection of connections.values()) {
      if (
        connection !== exceptConnection &&
        connection.user &&
        (!exceptAccountId || connection.user.id !== exceptAccountId)
      )
        yield connection.user.username;
    }
    for (const game of games.values()) {
      for (const player of game.players) {
        if (!exceptAccountId || player.user?.id !== exceptAccountId)
          yield player.name;
      }
    }
  }

  function nameIsTaken(key, connection, exceptAccountId) {
    if (pendingNames.has(key)) return true;
    for (const name of occupiedNames(connection, exceptAccountId)) {
      if (nameKey(name) === key) return true;
    }
    return false;
  }

  function listLobby() {
    return games
      .waiting()
      .filter((game) => game.players.length < game.requiredPlayers)
      .map((game) => ({
        roomId: game.id,
        roomName: game.name,
        language: game.language,
        players: game.players.map(({ name }) => name),
        requiredPlayers: game.requiredPlayers,
      }));
  }

  function broadcastLobby() {
    const message = { type: "rooms", rooms: listLobby() };
    for (const connection of connections.values()) {
      if (!connection.ready) send(connection.socket, message);
    }
  }

  function detachPlayer(player) {
    const connection = connections.get(player.ws);
    if (connection) connection.membership = null;
    player.ws = null;
  }

  function clearReconnectTimer(player) {
    clearTimeout(reconnectTimers.get(player));
    reconnectTimers.delete(player);
  }

  function attachPlayer(game, player, connection) {
    clearReconnectTimer(player);
    detachPlayer(player);
    player.ws = connection.socket;
    connection.membership = { game, player };
  }

  function seatPlayer(game, connection, user, timestamp) {
    const renamed = user !== connection.user;
    connection.user = user;
    const player = {
      name: user.username,
      user,
      ws: null,
      score: 0,
      surrendered: false,
    };
    if (user.type === "guest") player.guestToken = randomUUID();
    game.players.push(player);
    attachPlayer(game, player, connection);
    // logGame(game, "joined", {
    //   playerId: user.id ?? null,
    //   playerName: player.name,
    //   timestamp,
    // });
    return { player, renamed };
  }

  function logGame(game, event, details) {
    const entry = { gameId: game.id, ...details };
    console.log(`[game] ${event} ${JSON.stringify(entry)}`);
  }

  // function logPlayerLeft(game, player, timestamp) {
  //   logGame(game, "left", {
  //     playerName: player.name,
  //     timestamp,
  //   });
  // }

  function removeGame(game, { timestamp, abandonedBy = null, result = null }) {
    if (games.get(game.id) !== game) return;
    recordHistory(game, (entry) =>
      history.endGame(entry, { timestamp, abandonedBy, result }),
    );
    games.remove(game.id);
    for (const player of game.players) {
      clearReconnectTimer(player);
      detachPlayer(player);
    }
    // logGame(game, "ended", {
    //   ...(game.status === "finished" && { scores: result }),
    //   timestamp,
    // });
  }

  function cancelGame(game, player) {
    const timestamp = new Date().toISOString();
    const started = game.status === "active";
    game.cancel(started ? player : undefined);
    // logPlayerLeft(game, player, timestamp);
    removeGame(game, {
      timestamp,
      abandonedBy: started ? player.name : null,
      result: started ? game.scores() : null,
    });
  }

  function leaveWaitingGame(game, player) {
    game.players.splice(game.players.indexOf(player), 1);
    detachPlayer(player);
    if (game.players.length === 0) {
      cancelGame(game, player);
      return;
    }
    const timestamp = new Date().toISOString();
    // logPlayerLeft(game, player, timestamp);
    const seat = participant(player);
    recordHistory(game, (entry) => history.leaveGame(entry, seat, timestamp));
  }

  function waitForReconnect(game, player) {
    const timer = setTimeout(() => {
      reconnectTimers.delete(player);
      if (game.status !== "active" || player.ws) return;
      cancelGame(game, player);
      broadcastLobby();
    }, reconnectTimeoutMs);
    timer.unref();
    reconnectTimers.set(player, timer);
  }

  function startGame(game, bot) {
    game.startGame();
    const timestamp = new Date().toISOString();
    // logGame(game, "started", { timestamp });
    const botSeat = bot && participant(bot);
    recordHistory(game, (entry) =>
      history.startGame(entry, timestamp, botSeat),
    );
    continueGame(game);
  }

  function continueGame(game) {
    if (game.status === "active" && game.playerInTurn === game.botName) {
      playBotTurn(game);
    }

    if (game.status === "finished") {
      removeGame(game, {
        timestamp: new Date().toISOString(),
        result: game.scores(),
      });
    } else if (game.status === "active" && game.playerInTurn === game.botName) {
      // When the bot is the only player left, yield between its turns.
      setImmediate(() => {
        try {
          if (game.status === "active") continueGame(game);
        } catch (error) {
          onError(error);
        }
      });
    }
  }

  function announceSeat(game, player) {
    send(player.ws, {
      type: "registered",
      name: player.name,
      roomId: game.id,
      roomName: game.name,
    });
  }

  function announceUser(connection) {
    send(connection.socket, {
      type: "user-updated",
      user: publicUser(connection.user),
    });
  }

  function roomError(connection, message) {
    send(connection.socket, { type: "room-error", message });
  }

  async function checkGuestAlias(connection, guest, key, onAccepted) {
    const previousUser = connection.user;
    pendingNames.add(key);
    connection.roomPending = true;
    try {
      const registered = await accounts.hasUsername(guest.username);
      if (
        !connections.has(connection.socket) ||
        connection.user !== previousUser
      )
        return;
      if (registered)
        return roomError(connection, "That screen name is already in use.");
      return onAccepted(guest);
    } catch (error) {
      onError(error);
      roomError(
        connection,
        "The server could not check that screen name. Try again.",
      );
    } finally {
      connection.roomPending = false;
      pendingNames.delete(key);
    }
  }

  function withScreenName(connection, screenName, onAccepted) {
    if (connection.roomPending) {
      return roomError(connection, "A table request is already in progress.");
    }
    const { user } = connection;
    if (user.type === "registered") {
      if (isReservedBotName(user.username)) {
        return roomError(
          connection,
          "That username is reserved for a bot. Change it in account settings to play.",
        );
      }
      return onAccepted(user);
    }
    const requested =
      typeof screenName === "string" ? screenName.trim().normalize("NFC") : "";
    if (!requested || requested === user.username) return onAccepted(user);
    if (history && /[\u0000\uD800-\uDFFF]/u.test(requested)) {
      return roomError(
        connection,
        "That screen name contains unsupported characters.",
      );
    }

    const key = nameKey(requested);
    if (isDefaultGuestName(requested) || isReservedBotName(requested)) {
      return roomError(connection, "That screen name is reserved.");
    }
    if (nameIsTaken(key, connection))
      return roomError(connection, "That screen name is already in use.");

    const guest = { type: "guest", username: requested };
    return accounts
      ? checkGuestAlias(connection, guest, key, onAccepted)
      : onAccepted(guest);
  }

  async function handleAccountAction(connection, data) {
    const action = data.type;
    const fail = (message, code) =>
      send(connection.socket, { type: "auth-error", action, message, code });
    const succeed = (recipient, token) =>
      send(recipient.socket, {
        type: "auth-success",
        action,
        user: publicUser(recipient.user),
        token,
      });

    if (connection.accountPending)
      return fail("An account request is already in progress.");
    if (action === "log-out") {
      const token = connection.accountToken;
      if (token) accounts.endSession(token);
      for (const recipient of connections.values()) {
        if (
          recipient !== connection &&
          (!token || recipient.accountToken !== token)
        )
          continue;
        recipient.accountToken = null;
        if (recipient.user.type === "registered")
          recipient.user = createGuest(occupiedNames());
        succeed(recipient);
      }
      return;
    }
    const updating = action === "update-account";
    const accountId =
      connection.user.type === "registered" ? connection.user.id : null;
    if (updating) {
      if (!accountId) return fail("Log in to change your account settings.");
      if (pendingAccountUpdates.has(accountId))
        return fail("An update for this account is already in progress.");
    } else if (accountId) {
      return fail("Log out before signing in again.");
    }
    if (action === "resume-session") {
      const user = registeredUser(accounts?.resumeSession(data.token));
      if (!user)
        return fail("Your session has ended. Log in again.", "invalid-session");
      connection.user = user;
      connection.accountToken = data.token;
      return succeed(connection, data.token);
    }
    if (!accounts)
      return fail(
        "Accounts require a PostgreSQL connection. Check the server's database configuration.",
      );

    const requestedName =
      (action === "sign-up" || updating) && typeof data.username === "string"
        ? data.username.trim()
        : "";
    const claimedName =
      requestedName && !isDefaultGuestName(requestedName) && !isReservedBotName(requestedName)
        ? nameKey(requestedName)
        : "";
    if (claimedName) {
      if (nameIsTaken(claimedName, connection, accountId))
        return fail("That username is already taken.");
      pendingNames.add(claimedName);
    }
    connection.accountPending = true;
    if (updating) pendingAccountUpdates.add(accountId);
    try {
      let result;
      if (updating) result = await accounts.updateAccount(accountId, data);
      else if (action === "sign-up") result = await accounts.signUp(data);
      else result = await accounts.logIn(data);

      if (result.error) return fail(result.error);
      const user = registeredUser(result.account);
      if (!user) return fail("The server could not load that account.");

      if (updating) {
        for (const recipient of connections.values()) {
          if (recipient.user?.id !== accountId) continue;
          recipient.user = user;
          if (recipient === connection) succeed(recipient, recipient.accountToken);
          else announceUser(recipient);
        }
        return;
      }

      if (!connections.has(connection.socket)) return;
      connection.user = user;
      connection.accountToken = accounts.startSession(result.account);
      succeed(connection, connection.accountToken);
    } catch (error) {
      onError(
        new Error(`Account request failed (${error.code || error.name}).`),
      );
      fail("The server could not process that account request. Try again.");
    } finally {
      connection.accountPending = false;
      if (updating) pendingAccountUpdates.delete(accountId);
      if (claimedName) pendingNames.delete(claimedName);
    }
  }

  async function handleHistoryRequest(connection, { type: action, requestId, gameId }) {
    const fail = (message) =>
      send(connection.socket, { type: "history-error", action, requestId, message });
    if (connection.user.type !== "registered") return fail("Log in to view game history.");
    if (!history) return fail("Game history is unavailable.");

    const userId = connection.user.id;
    const gettingMoves = action === "get-game-moves";
    if (gettingMoves && (typeof gameId !== "string" || !GAME_ID_PATTERN.test(gameId))) {
      return fail("Choose a valid game.");
    }

    try {
      const response = gettingMoves
        ? { type: "game-moves", gameId, moves: await history.getGameMoves(userId, gameId) }
        : { type: "game-history", games: await history.getGameHistory(userId) };
      if (connection.user.id === userId) send(connection.socket, { ...response, requestId });
    } catch (error) {
      onError(new Error(`Could not handle ${action}.`, { cause: error }));
      if (connection.user.id === userId) fail("The server could not load game history. Try again.");
    }
  }

  function createGame(connection, data, solo) {
    if (connection.membership)
      return roomError(
        connection,
        "Leave your current room before creating a new one.",
      );
    const language = data.lang === undefined ? DEFAULT_LANGUAGE : data.lang;
    const requiredPlayers =
      solo || data.playerCnt === undefined ? 2 : Number(data.playerCnt);
    if (
      !hasLanguage(language) ||
      !Number.isSafeInteger(requiredPlayers) ||
      requiredPlayers < 2
    ) {
      send(connection.socket, {
        type: "error",
        message: "Choose a supported language and at least two players.",
      });
      return;
    }

    return withScreenName(connection, data.screenName, (user) => {
      if (connection.membership)
        return roomError(
          connection,
          "Leave your current room before creating a new one.",
        );
      const mode = solo ? "solo" : "multiplayer";
      const game = games.create({
        mode,
        requiredPlayers,
        language,
        difficulty: data.difficulty,
      });
      const timestamp = new Date().toISOString();
      // logGame(game, "created", {
      //   mode,
      //   language,
      //   requiredPlayers,
      //   timestamp,
      // });
      const { player, renamed } = seatPlayer(game, connection, user, timestamp);
      const creator = participant(player);
      recordHistory(game, (entry) =>
        history.createGame(entry, creator, timestamp),
      );
      if (solo) {
        const bot = {
          name: game.botName,
          user: null,
          ws: null,
          score: 0,
          surrendered: false,
        };
        game.players.push(bot);
        startGame(game, bot);
      } else {
        broadcastLobby();
        announceSeat(game, player);
      }
      if (renamed) announceUser(connection);
    });
  }

  function joinGame(connection, game, screenName) {
    if (!game) return;
    const { user, membership } = connection;
    const accountAlreadySeated =
      user.type === "registered" &&
      game.players.some(
        ({ user: seated }) =>
          seated?.type === "registered" && seated.id === user.id,
      );
    if (membership?.game === game || accountAlreadySeated) {
      return roomError(connection, "You are already in this table.");
    }
    if (membership)
      return roomError(
        connection,
        "Leave your current room before joining another one.",
      );
    if (
      game.status !== "waiting" ||
      game.players.length >= game.requiredPlayers
    )
      return;

    return withScreenName(connection, screenName, (seatedUser) => {
      if (connection.membership)
        return roomError(
          connection,
          "Leave your current room before joining another one.",
        );
      if (
        game.status !== "waiting" ||
        game.players.length >= game.requiredPlayers
      ) {
        return roomError(connection, "This table is no longer available.");
      }
      if (
        game.players.some(
          ({ name }) => nameKey(name) === nameKey(seatedUser.username),
        )
      ) {
        return roomError(connection, "That screen name is already in use.");
      }

      const timestamp = new Date().toISOString();
      const { player, renamed } = seatPlayer(
        game,
        connection,
        seatedUser,
        timestamp,
      );
      const seat = participant(player);
      recordHistory(game, (entry) => history.joinGame(entry, seat, timestamp));
      broadcastLobby();
      if (game.players.length === game.requiredPlayers) {
        startGame(game);
      } else {
        announceSeat(game, player);
      }
      if (renamed) announceUser(connection);
    });
  }

  function leaveGame(connection) {
    if (!connection.membership) return;

    const { game, player } = connection.membership;
    if (game.status === "active") {
      cancelGame(game, player);
    } else if (game.status === "waiting") {
      leaveWaitingGame(game, player);
    }
    broadcastLobby();
  }

  function reconnect(connection, game, guestToken) {
    const { membership, user } = connection;
    const player = game?.players.find(({ user: owner, guestToken: token }) => {
      if (typeof guestToken === "string") return token === guestToken;
      return (
        user.type === "registered" &&
        owner?.type === "registered" &&
        owner.id === user.id
      );
    });
    if (
      game?.status !== "active" ||
      !player ||
      (membership && membership.player !== player)
    ) {
      send(connection.socket, { type: "failed-to-reconnect" });
      return;
    }

    const previousConnection = connections.get(player.ws);
    attachPlayer(game, player, connection);
    if (player.user.type === "guest") {
      if (user.type === "guest" && user.username !== player.name) {
        connection.user = player.user;
        announceUser(connection);
      }
      if (
        previousConnection &&
        previousConnection !== connection &&
        previousConnection.user.type === "guest" &&
        previousConnection.user.username === player.name
      ) {
        previousConnection.user = createGuest(occupiedNames());
        announceUser(previousConnection);
      }
    }
    game.sendReconnectState(player);
  }

  async function handleMessage(connection, data) {
    if (!connections.has(connection.socket)) return;
    if (ACCOUNT_ACTIONS.has(data.type))
      return handleAccountAction(connection, data);
    if (data.type === "get-game-history" || data.type === "get-game-moves")
      return handleHistoryRequest(connection, data);
    const game = games.get(data.roomId);
    switch (data.type) {
      case "create-game":
        return createGame(connection, data, false);
      case "create-solo-game":
        return createGame(connection, data, true);
      case "join":
        return joinGame(connection, game, data.screenName ?? data.name);
      case "leave-room":
        return leaveGame(connection);
      case "reconnect":
        return reconnect(connection, game, data.guestToken);
    }

    const action = GAME_ACTIONS.get(data.type);
    if (!action || !game || connection.membership?.game !== game) return;
    const { player } = connection.membership;
    if (data.player !== undefined && data.player !== player.name) return;
    if (!game.canAct(player)) return;

    const advanced = await action(game, player, data);
    if (
      games.get(game.id) === game &&
      (advanced || game.status === "finished")
    ) {
      continueGame(game);
    }
  }

  function handleConnection(socket, request) {
    const connection = {
      socket,
      user: null,
      membership: null,
      ready: null,
      accountPending: false,
      accountToken: null,
      roomPending: false,
    };
    connections.set(socket, connection);
    bindSocket(socket, {
      onMessage: async (data) => {
        if (connection.ready) await connection.ready;
        return handleMessage(connection, data);
      },
      onClose: () => {
        if (connection.membership) {
          const { game, player } = connection.membership;
          if (game.status === "waiting") leaveWaitingGame(game, player);
          else {
            detachPlayer(player);
            if (game.status === "active") waitForReconnect(game, player);
          }
        }
        connections.delete(socket);
        broadcastLobby();
      },
      onError,
    });

    function welcome(account) {
      if (!connections.has(socket)) return;
      connection.user ??=
        registeredUser(account) ?? createGuest(occupiedNames());
      connection.ready = null;
      send(socket, {
        type: "connection-success",
        message: "Connected to server",
        user: publicUser(connection.user),
      });
      send(socket, { type: "rooms", rooms: listLobby() });
    }

    if (!resolveRegisteredUser) {
      welcome();
      return;
    }

    connection.ready = Promise.resolve()
      .then(() => resolveRegisteredUser(request))
      .catch((error) => {
        onError(error);
      })
      .then(welcome);
    return connection.ready;
  }

  // Called by server-side authentication once it has verified the account.
  function setRegisteredUser(socket, account) {
    const connection = connections.get(socket);
    const user = registeredUser(account);
    if (!connection || !user) return false;

    connection.user = user;
    if (!connection.ready) announceUser(connection);
    return true;
  }

  return { handleConnection, games, listLobby, setRegisteredUser };
}

module.exports = { createGameService };
