const { randomUUID } = require("node:crypto");
const { playBotTurn } = require("../bot");
const { DEFAULT_LANGUAGE, hasLanguage } = require("../languages");
const { bindSocket, send } = require("../websocket/connection");
const { createGuest, isDefaultGuestName, nameKey, publicUser } = require("../websocket/users");
const { BOT_NAME } = require("./constants");
const { GameStore } = require("./store");

const ACCOUNT_ACTIONS = new Set(["sign-up", "log-in", "log-out", "resume-session"]);

const GAME_ACTIONS = new Map([
  ["update-board-cell", (game, player, data) => game.placeTile(player, data)],
  ["cancel-turn", (game, player) => game.packBackLetters(player.name)],
  ["turn", (game, player) => game.submitTurn(player)],
  ["change-all-letters", (game, player) => game.exchangeLetters(player)],
  ["shuffle", (game, player) => game.shuffleRack(player)],
  ["surrender", (game, player) => game.surrender(player)],
]);

function registeredUser(account) {
  const username = typeof account?.username === "string"
    ? account.username.trim()
    : "";
  if (typeof account?.id === "string" && account.id.trim() && username && username !== BOT_NAME) {
    return { type: "registered", id: account.id, username };
  }
}

function createGameService({ accounts, onError = console.error, resolveRegisteredUser } = {}) {
  const games = new GameStore((player, message) => send(player.ws, message));
  const connections = new Map();
  const pendingNames = new Set();

  function* occupiedNames(exceptConnection) {
    for (const connection of connections.values()) {
      if (connection !== exceptConnection && connection.user) yield connection.user.username;
    }
    for (const game of games.values()) {
      for (const player of game.players) yield player.name;
    }
  }

  function nameIsTaken(key, connection) {
    if (pendingNames.has(key)) return true;
    for (const name of occupiedNames(connection)) {
      if (nameKey(name) === key) return true;
    }
    return false;
  }

  function listLobby() {
    return games.waiting()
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

  function attachPlayer(game, player, connection) {
    detachPlayer(player);
    player.ws = connection.socket;
    connection.membership = { game, player };
  }

  function seatPlayer(game, connection, user) {
    const renamed = user !== connection.user;
    connection.user = user;
    const player = { name: user.username, user, ws: null, score: 0, surrendered: false };
    if (user.type === "guest") player.guestToken = randomUUID();
    game.players.push(player);
    attachPlayer(game, player, connection);
    return { player, renamed };
  }

  function removeGame(game) {
    for (const player of game.players) detachPlayer(player);
    games.remove(game.id);
  }

  function leaveWaitingGame(game, player) {
    game.players.splice(game.players.indexOf(player), 1);
    detachPlayer(player);
    if (game.players.length === 0) {
      game.cancel();
      removeGame(game);
    }
  }

  function continueGame(game) {
    if (game.status !== "active") {
      removeGame(game);
      return;
    }
    if (game.playerInTurn !== BOT_NAME) return;

    playBotTurn(game);
    if (game.status !== "active") {
      removeGame(game);
    } else if (game.playerInTurn === BOT_NAME) {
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
    send(connection.socket, { type: "user-updated", user: publicUser(connection.user) });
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
      if (!connections.has(connection.socket) || connection.user !== previousUser) return;
      if (registered) return roomError(connection, "That screen name is already in use.");
      return onAccepted(guest);
    } catch (error) {
      onError(error);
      roomError(connection, "The server could not check that screen name. Try again.");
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
    const requested = typeof screenName === "string" ? screenName.trim().normalize("NFC") : "";
    if (user.type === "registered" || !requested || requested === user.username) return onAccepted(user);

    const key = nameKey(requested);
    if (isDefaultGuestName(requested) || key === nameKey(BOT_NAME)) {
      return roomError(connection, "That screen name is reserved.");
    }
    if (nameIsTaken(key, connection)) return roomError(connection, "That screen name is already in use.");

    const guest = { type: "guest", username: requested };
    return accounts ? checkGuestAlias(connection, guest, key, onAccepted) : onAccepted(guest);
  }

  async function handleAccountAction(connection, data) {
    const action = data.type;
    const fail = (message, code) => send(connection.socket, { type: "auth-error", action, message, code });
    const succeed = (recipient, token) => send(recipient.socket, {
      type: "auth-success", action, user: publicUser(recipient.user), token,
    });

    if (connection.accountPending) return fail("An account request is already in progress.");
    if (action === "log-out") {
      const token = connection.accountToken;
      if (token) accounts.endSession(token);
      for (const recipient of connections.values()) {
        if (recipient !== connection && (!token || recipient.accountToken !== token)) continue;
        recipient.accountToken = null;
        if (recipient.user.type === "registered") recipient.user = createGuest(occupiedNames());
        succeed(recipient);
      }
      return;
    }
    if (connection.user.type === "registered") return fail("Log out before signing in again.");
    if (action === "resume-session") {
      const user = registeredUser(accounts?.resumeSession(data.token));
      if (!user) return fail("Your session has ended. Log in again.", "invalid-session");
      connection.user = user;
      connection.accountToken = data.token;
      return succeed(connection, data.token);
    }
    if (!accounts) return fail("Accounts require a PostgreSQL connection. Check the server's database configuration.");

    const signupName = action === "sign-up" && typeof data.username === "string"
      ? data.username.trim()
      : "";
    const claimedName = signupName && !isDefaultGuestName(signupName) ? nameKey(signupName) : "";
    if (claimedName) {
      if (nameIsTaken(claimedName, connection)) return fail("That username is already taken.");
      pendingNames.add(claimedName);
    }
    connection.accountPending = true;
    try {
      const { account, error } = action === "sign-up" ? await accounts.signUp(data) : await accounts.logIn(data);
      if (!connections.has(connection.socket)) return;
      if (error) return fail(error);

      const user = registeredUser(account);
      if (!user) return fail("The server could not load that account.");
      connection.user = user;
      connection.accountToken = accounts.startSession(account);
      succeed(connection, connection.accountToken);
    } catch (error) {
      onError(new Error(`Account request failed (${error.code || error.name}).`));
      fail("The server could not process that account request. Try again.");
    } finally {
      connection.accountPending = false;
      if (claimedName) pendingNames.delete(claimedName);
    }
  }

  function createGame(connection, data, solo) {
    if (connection.membership) return roomError(connection, "Leave your current room before creating a new one.");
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
      if (connection.membership) return roomError(connection, "Leave your current room before creating a new one.");
      const game = games.create({ requiredPlayers, language, difficulty: data.difficulty });
      const { player, renamed } = seatPlayer(game, connection, user);
      if (solo) {
        game.players.push({
          name: BOT_NAME, user: null, ws: null, score: 0, surrendered: false,
        });
        game.startGame();
        continueGame(game);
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
    const accountAlreadySeated = user.type === "registered" && game.players.some(({ user: seated }) => (
      seated?.type === "registered" && seated.id === user.id
    ));
    if (membership?.game === game || accountAlreadySeated) {
      return roomError(connection, "You are already in this table.");
    }
    if (membership) return roomError(connection, "Leave your current room before joining another one.");
    if (game.status !== "waiting" || game.players.length >= game.requiredPlayers) return;

    return withScreenName(connection, screenName, (seatedUser) => {
      if (connection.membership) return roomError(connection, "Leave your current room before joining another one.");
      if (game.status !== "waiting" || game.players.length >= game.requiredPlayers) {
        return roomError(connection, "This table is no longer available.");
      }
      if (game.players.some(({ name }) => nameKey(name) === nameKey(seatedUser.username))) {
        return roomError(connection, "That screen name is already in use.");
      }

      const { player, renamed } = seatPlayer(game, connection, seatedUser);
      broadcastLobby();
      if (game.players.length === game.requiredPlayers) {
        game.startGame();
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
      game.cancel(player);
      removeGame(game);
    } else if (game.status === "waiting") {
      leaveWaitingGame(game, player);
    }
    broadcastLobby();
  }

  function reconnect(connection, game, guestToken) {
    const { membership, user } = connection;
    const player = game?.players.find(({ user: owner, guestToken: token }) => {
      if (typeof guestToken === "string") return token === guestToken;
      return user.type === "registered" && owner?.type === "registered" && owner.id === user.id;
    });
    if (game?.status !== "active" || !player || (membership && membership.player !== player)) {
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
      if (previousConnection && previousConnection !== connection &&
          previousConnection.user.type === "guest" && previousConnection.user.username === player.name) {
        previousConnection.user = createGuest(occupiedNames());
        announceUser(previousConnection);
      }
    }
    game.sendReconnectState(player);
  }

  async function handleMessage(connection, data) {
    if (!connections.has(connection.socket)) return;
    if (ACCOUNT_ACTIONS.has(data.type)) return handleAccountAction(connection, data);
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
    if (advanced && games.get(game.id) === game) continueGame(game);
  }

  function handleConnection(socket, request) {
    const connection = {
      socket, user: null, membership: null, ready: null,
      accountPending: false, accountToken: null, roomPending: false,
    };
    connections.set(socket, connection);
    bindSocket(socket, {
      onMessage: async (data) => {
        if (connection.ready) await connection.ready;
        return handleMessage(connection, data);
      },
      onClose: () => {
        connections.delete(socket);
        if (connection.membership) {
          const { game, player } = connection.membership;
          if (game.status === "waiting") leaveWaitingGame(game, player);
          else detachPlayer(player);
        }
        broadcastLobby();
      },
      onError,
    });

    function welcome(account) {
      if (!connections.has(socket)) return;
      connection.user ??= registeredUser(account) ?? createGuest(occupiedNames());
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
      .catch((error) => { onError(error); })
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
