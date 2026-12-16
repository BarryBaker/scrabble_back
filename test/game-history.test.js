const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const test = require("node:test");
const { setImmediate } = require("node:timers/promises");
const { CLOSED, OPEN } = require("ws");
const { createGameService } = require("../src/game/service");

class TestSocket extends EventEmitter {
  readyState = OPEN;
  messages = [];

  send(payload) {
    this.messages.push(JSON.parse(payload));
  }

  command(type, fields) {
    this.emit("message", JSON.stringify({ type, ...fields }));
  }

  findMessage(type) {
    const message = this.messages.findLast((entry) => entry.type === type);
    assert.ok(message, `Did not receive ${type}`);
    return message;
  }

  disconnect() {
    this.readyState = CLOSED;
    this.emit("close");
  }
}

function setup(t, createGameGate) {
  t.mock.method(console, "log", () => {});
  const methods = ["createGame", "joinGame", "leaveGame", "startGame", "recordMove", "endGame"];
  const calls = [];
  const errors = [];
  const history = Object.fromEntries(methods.map((method) => [
    method,
    async (...args) => {
      calls.push([method, args]);
      if (method === "createGame") await createGameGate;
    },
  ]));
  const service = createGameService({ history, onError: (error) => errors.push(error) });
  const connect = () => {
    const socket = new TestSocket();
    service.handleConnection(socket);
    return socket;
  };
  return { service, calls, errors, connect };
}

function assertTimestamp(timestamp) {
  assert.equal(typeof timestamp, "string");
  assert.equal(new Date(timestamp).toISOString(), timestamp);
}

function historyDetails(calls, game) {
  return calls.map(([method, [snapshot, ...args]]) => {
    assert.deepEqual(snapshot, game);
    if (method === "endGame") {
      const { timestamp, ...outcome } = args[0];
      assertTimestamp(timestamp);
      return [method, outcome];
    }
    if (method === "startGame") {
      const [timestamp, bot] = args;
      assertTimestamp(timestamp);
      return bot ? [method, bot] : [method];
    }
    const [player, timestamp] = args;
    assertTimestamp(timestamp);
    return [method, player];
  });
}

test("serves history and moves for the verified account", async (t) => {
  const gameId = "49b764e3-f605-4508-b9e0-80ead07cd0c5";
  const result = { Alice: 8, Bob: 4 };
  const games = [{ game_id: gameId, result, started_at: "2026-12-15T10:00:00.000Z" }];
  const moves = [{ letters: [{ letter: "A", place: "board-7-7" }], scores: result }];
  const history = {
    getGameHistory: t.mock.fn(async () => games),
    getGameMoves: t.mock.fn(async () => moves),
  };
  const service = createGameService({ history });
  const socket = new TestSocket();
  service.handleConnection(socket);

  for (const [requestId, action] of ["get-game-history", "get-game-moves"].entries()) {
    socket.command(action, { requestId, gameId, userId: "42" });
    assert.deepEqual(socket.findMessage("history-error"), {
      type: "history-error", action, requestId, message: "Log in to view game history.",
    });
  }
  assert.equal(history.getGameHistory.mock.callCount(), 0);
  assert.equal(history.getGameMoves.mock.callCount(), 0);

  assert.ok(service.setRegisteredUser(socket, { id: "42", username: "Alice" }));
  socket.command("get-game-moves", { requestId: 2, gameId: "invalid" });
  assert.deepEqual(socket.findMessage("history-error"), {
    type: "history-error", action: "get-game-moves", requestId: 2, message: "Choose a valid game.",
  });
  assert.equal(history.getGameMoves.mock.callCount(), 0);

  socket.command("get-game-history", { requestId: 3, userId: "99" });
  socket.command("get-game-moves", { requestId: 4, gameId, userId: "99" });
  await setImmediate();

  assert.deepEqual(history.getGameHistory.mock.calls[0].arguments, ["42"]);
  assert.deepEqual(history.getGameMoves.mock.calls[0].arguments, ["42", gameId]);
  assert.deepEqual(socket.findMessage("game-history"), { type: "game-history", requestId: 3, games });
  assert.deepEqual(socket.findMessage("game-moves"), { type: "game-moves", requestId: 4, gameId, moves });
});

test("discards an in-flight history response after logout", async () => {
  let releaseHistory;
  const pendingHistory = new Promise((resolve) => { releaseHistory = resolve; });
  const service = createGameService({ history: { getGameHistory: () => pendingHistory } });
  const socket = new TestSocket();
  service.handleConnection(socket);
  assert.ok(service.setRegisteredUser(socket, { id: "42", username: "Alice" }));

  socket.command("get-game-history", { requestId: 1 });
  socket.command("log-out");
  releaseHistory([]);
  await setImmediate();

  assert.equal(socket.findMessage("auth-success").user.type, "guest");
  assert.ok(socket.messages.every(({ type }) => type !== "game-history"));
});

test("records each waiting admission and departure when the game never starts", async (t) => {
  const { calls, errors, connect } = setup(t);
  const creator = connect();
  const guest = connect();
  creator.command("create-game", { playerCnt: 3, lang: "en_GB" });
  const { roomId, name } = creator.findMessage("registered");
  guest.command("join", { roomId });
  const guestName = guest.findMessage("registered").name;
  guest.command("leave-room");
  guest.command("join", { roomId });
  creator.command("leave-room");
  guest.disconnect();
  await setImmediate();

  const game = { id: roomId, mode: "multiplayer", language: "en_GB", requiredPlayers: 3 };
  const host = { name, userId: null };
  const visitor = { name: guestName, userId: null };
  assert.deepEqual(historyDetails(calls, game), [
    ["createGame", host],
    ["joinGame", visitor],
    ["leaveGame", visitor],
    ["joinGame", visitor],
    ["leaveGame", host],
    ["endGame", { abandonedBy: null, result: null }],
  ]);
  assert.deepEqual(errors, []);
});

test("accepts Unicode screen names that PostgreSQL can store", async (t) => {
  const { calls, errors, connect } = setup(t);
  const creator = connect();
  for (const screenName of ["Guest\u0000name", "Guest\uD800name"]) {
    creator.command("create-game", { screenName });
    assert.equal(
      creator.findMessage("room-error").message,
      "That screen name contains unsupported characters.",
    );
  }

  creator.command("create-game", { screenName: "Guest 🐝" });
  await setImmediate();
  assert.equal(creator.findMessage("registered").name, "Guest 🐝");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1][1], { name: "Guest 🐝", userId: null });
  assert.deepEqual(errors, []);
});

test("writes game history in order and captures standings when a player abandons", async (t) => {
  let releaseCreate;
  const createGameGate = new Promise((resolve) => { releaseCreate = resolve; });
  t.after(releaseCreate);
  const { service, calls, errors, connect } = setup(t, createGameGate);
  const creator = connect();
  const guest = connect();
  const account = { username: "Registered host", id: "42" };
  assert.ok(service.setRegisteredUser(creator, account));
  creator.command("create-game", { lang: "en_GB" });
  const { roomId } = creator.findMessage("registered");
  guest.command("join", { roomId });
  const { name: guestName } = guest.findMessage("new-player");
  const game = service.games.get(roomId);
  game.players.find(({ name }) => name === account.username).score = 14;
  guest.command("leave-room");
  assert.equal(service.games.get(roomId), undefined);

  await setImmediate();
  assert.deepEqual(calls.map(([method]) => method), ["createGame"]);
  releaseCreate();
  await setImmediate();

  const snapshot = { id: roomId, mode: "multiplayer", language: "en_GB", requiredPlayers: 2 };
  assert.deepEqual(historyDetails(calls, snapshot), [
    ["createGame", { name: account.username, userId: account.id }],
    ["joinGame", { name: guestName, userId: null }],
    ["startGame"],
    ["endGame", { abandonedBy: guestName, result: { [account.username]: 14, [guestName]: 0 } }],
  ]);
  assert.deepEqual(errors, []);
});

test("reports a failed history write without applying dependent writes", async (t) => {
  let rejectCreate;
  const createGameGate = new Promise((resolve, reject) => { rejectCreate = reject; });
  const { service, calls, errors, connect } = setup(t, createGameGate);
  const creator = connect();
  const guest = connect();
  creator.command("create-game", { lang: "en_GB" });
  const { roomId } = creator.findMessage("registered");
  guest.command("join", { roomId });
  guest.command("leave-room");
  assert.equal(creator.findMessage("room-canceled").playerName, "Player 2");
  assert.equal(service.games.get(roomId), undefined);

  await setImmediate();
  const insertFailure = new Error("Insert failed");
  rejectCreate(insertFailure);
  await setImmediate();

  assert.deepEqual(calls.map(([method]) => method), ["createGame"]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].cause, insertFailure);
});

test("stores settled scores when the game finishes normally", async (t) => {
  const { service, calls, errors, connect } = setup(t);
  const creator = connect();
  const guest = connect();
  creator.command("create-game", { lang: "en_GB" });
  const { roomId, name: creatorName } = creator.findMessage("registered");
  guest.command("join", { roomId });
  const { name: guestName } = guest.findMessage("new-player");
  const game = service.games.get(roomId);
  game.allLetters = [
    { place: `player-${creatorName}`, points: 2 },
    { place: `player-${guestName}`, points: 3 },
  ];
  const sockets = { [creatorName]: creator, [guestName]: guest };
  sockets[game.playerInTurn].command("surrender", { roomId });
  sockets[game.playerInTurn].command("surrender", { roomId });
  await setImmediate();
  assert.equal(service.games.get(roomId), undefined);

  const snapshot = { id: roomId, mode: "multiplayer", language: "en_GB", requiredPlayers: 2 };
  assert.deepEqual(historyDetails(calls, snapshot).at(-1), [
    "endGame", { abandonedBy: null, result: { [creatorName]: -2, [guestName]: -3 } },
  ]);
  assert.deepEqual(errors, []);
});

test("records a move snapshot before the next draw mutates the game", async (t) => {
  const { service, calls, errors, connect } = setup(t);
  const creator = connect();
  const guest = connect();
  creator.command("create-game", { lang: "en_GB" });
  const { roomId, name } = creator.findMessage("registered");
  const guestName = "bag player";
  guest.command("join", { roomId, screenName: guestName });
  const game = service.games.get(roomId);
  const player = game.players.find((seat) => seat.name === name);
  const draw = { id: 5, letter: "T", place: "bag" };
  game.allLetters = [
    { id: 1, letter: "B", place: "board-7-7", confirmed: true },
    { id: 2, letter: "A", place: "board-7-8" },
    { id: 3, letter: "A", place: `player-${name}` },
    { id: 4, letter: "B", place: `player-${guestName}` },
    draw,
  ];

  game.commitTurn(player, 4);
  assert.equal(draw.place, `player-${name}`);
  game.allLetters[3].place = "board-7-9";
  await setImmediate();

  assert.deepEqual(calls.map(([method]) => method), [
    "createGame", "joinGame", "startGame", "recordMove",
  ]);
  assert.deepEqual(calls.at(-1), ["recordMove", [roomId, {
    letters: [
      { letter: "B", place: "board-7-7" },
      { letter: "A", place: "board-7-8" },
      { letter: "A", place: `player-${name}` },
      { letter: "B", place: `player-${guestName}` },
    ],
    score: { [name]: 4, [guestName]: 0 },
  }]]);
  assert.deepEqual(errors, []);
});

for (const [language, difficulty, botName] of [
  ["en_GB", "easy", "Casual Clay"],
  ["en_GB", "medium", "Okay Owen"],
  ["en_GB", "hard", "Ruthless Ruth"],
  ["nl_NL", "easy", "Blunderende Bas"],
  ["nl_NL", "medium", "Handige Henk"],
  ["nl_NL", "hard", "Meester Max"],
  ["hu_HU", "easy", "Kezdő Kálmán"],
  ["hu_HU", "medium", "Fifikás Feri"],
  ["hu_HU", "hard", "Betűbűvész Bence"],
  ["en_GB", undefined, "Okay Owen"],
  ["en_GB", "unknown", "Okay Owen"],
]) {
  test(`shows and records ${botName} for ${language} at ${difficulty ?? "default"} difficulty`, async (t) => {
    const { calls, errors, connect } = setup(t);
    const creator = connect();
    creator.command("create-solo-game", { lang: language, difficulty });
    const { roomId, name } = creator.findMessage("new-player");
    assert.ok(creator.findMessage("players").players.includes(botName));
    await setImmediate();

    const game = { id: roomId, mode: "solo", language, requiredPlayers: 2 };
    const lifecycleCalls = calls.filter(([method]) => method !== "recordMove");
    assert.deepEqual(historyDetails(lifecycleCalls, game), [
      ["createGame", { name, userId: null }],
      ["startGame", { name: botName, userId: null }],
    ]);
    assert.deepEqual(errors, []);
  });
}
