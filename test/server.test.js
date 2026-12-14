const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const test = require("node:test");
const { setImmediate } = require("node:timers/promises");
const { OPEN, CLOSED } = require("ws");
const { createGameService } = require("../src/game/service");

class TestSocket extends EventEmitter {
  readyState = OPEN;
  messages = [];

  send(payload) {
    assert.equal(this.readyState, OPEN);
    const message = JSON.parse(payload);
    this.messages.push(message);
    this.emit("outgoing", message);
  }

  command(type, fields) {
    this.emit("message", Buffer.from(JSON.stringify({ type, ...fields })));
  }

  takeMessages() {
    return this.messages.splice(0);
  }

  waitFor(type) {
    const queued = this.messages.find((message) => message.type === type);
    if (queued) return Promise.resolve(queued);

    return new Promise((resolve, reject) => {
      const receive = (message) => {
        if (message.type !== type) return;
        clearTimeout(timeout);
        this.off("outgoing", receive);
        resolve(message);
      };
      const timeout = setTimeout(() => {
        this.off("outgoing", receive);
        reject(new Error(`Did not receive ${type}`));
      }, 3000);
      this.on("outgoing", receive);
    });
  }

  disconnect() {
    this.readyState = CLOSED;
    this.emit("close");
  }
}

function connect(service, username) {
  const socket = new TestSocket();
  service.handleConnection(socket);
  const messages = socket.takeMessages();
  assert.deepEqual(types(messages), ["connection-success", "rooms"]);
  if (username) {
    assert.deepEqual(messages[0].user, { type: "guest", username });
  }
  return socket;
}

function types(messages) {
  return messages.map(({ type }) => type);
}

function lifecycleLogs(log) {
  return log.mock.calls.map(({ arguments: [line] }) => {
    const [, event, payload] = /^\[game\] (\w+) (.+)$/.exec(line);
    const { timestamp, ...fields } = JSON.parse(payload);
    assert.equal(typeof timestamp, "string");
    assert.equal(new Date(timestamp).toISOString(), timestamp);
    return { event, ...fields };
  });
}

function joinedLog(gameId, playerName, playerId = null) {
  return { event: "joined", gameId, playerId, playerName };
}

function leftLog(gameId, playerName) {
  return { event: "left", gameId, playerName };
}

function findMessage(messages, type) {
  const message = messages.findLast((entry) => entry.type === type);
  assert.ok(message, `Did not receive ${type}`);
  return message;
}

function guestNameUpdate(username) {
  return { type: "user-updated", user: { type: "guest", username } };
}

function roomError(message) {
  return { type: "room-error", message };
}

function createTable(socket, fields, renamedTo) {
  socket.command("create-game", {
    name: "Kitchen table",
    playerCnt: 2,
    lang: "en_GB",
    ...fields,
  });
  const messages = socket.takeMessages();
  const expected = ["rooms", "registered"];
  if (renamedTo) expected.push("user-updated");
  assert.deepEqual(types(messages), expected);
  const [{ rooms }, registration] = messages;
  const room = rooms.find(({ roomId }) => roomId === registration.roomId);
  assert.ok(room);
  assert.deepEqual(registration, {
    type: "registered",
    name: room.players[0],
    roomId: room.roomId,
    roomName: room.roomName,
  });
  if (renamedTo) assert.deepEqual(messages[2], guestNameUpdate(renamedTo));
  return room;
}

function startTable(service = createGameService()) {
  const alice = connect(service);
  const bob = connect(service);
  const { roomId } = createTable(alice);
  bob.takeMessages();
  bob.command("join", { roomId });
  const aliceStart = alice.takeMessages();
  const bobStart = bob.takeMessages();
  const aliceName = findMessage(aliceStart, "new-player").name;
  const bobName = findMessage(bobStart, "new-player").name;
  const { player } = findMessage(aliceStart, "turn");
  const [active, other, otherName, activeStart] = player === aliceName
    ? [alice, bob, bobName, aliceStart]
    : [bob, alice, aliceName, bobStart];
  return { service, roomId, player, otherName, active, other, activeStart };
}

function seedRack(game, player, letters) {
  const rackPlace = `player-${player}`;
  const tiles = new Map();

  for (const letter of letters) {
    const rackTile = game.allLetters.find(
      (tile) => tile.place === rackPlace && tile.letter === letter,
    );
    if (rackTile) {
      tiles.set(letter, rackTile);
      continue;
    }

    const neededTile = game.allLetters.find((tile) => tile.letter === letter);
    const spareTile = game.allLetters.find(
      (tile) => tile.place === rackPlace && tiles.get(tile.letter) !== tile,
    );
    spareTile.place = neededTile.place;
    neededTile.place = rackPlace;
    tiles.set(letter, neededTile);
  }

  return tiles;
}

function place(socket, roomId, tile, colIndex, options) {
  socket.command("update-board-cell", {
    roomId,
    id: String(tile.id),
    rowIndex: 7,
    colIndex,
    ...options,
  });
}

test("seats the creator under a generated label and starts players with private racks", (t) => {
  const log = t.mock.method(console, "log", () => {});
  const service = createGameService();
  const alice = connect(service, "Player 1");
  const bob = connect(service, "Player 2");
  const table = createTable(alice);
  assert.match(table.roomId, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
  assert.deepEqual(table, {
    roomId: table.roomId,
    roomName: "Room 1",
    language: "en_GB",
    players: ["Player 1"],
    requiredPlayers: 2,
  });
  assert.deepEqual(bob.takeMessages(), [{ type: "rooms", rooms: [table] }]);

  const { roomId, roomName } = table;
  assert.equal(service.games.get(roomId).status, "waiting");
  const created = {
    event: "created", gameId: roomId, mode: "multiplayer", language: "en_GB", requiredPlayers: 2,
  };
  const creatorJoined = joinedLog(roomId, "Player 1");
  assert.deepEqual(lifecycleLogs(log), [created, creatorJoined]);
  alice.command("join", { roomId });
  assert.deepEqual(alice.takeMessages(), [roomError("You are already in this table.")]);
  bob.command("join", { name: "Bob", roomId });
  const aliceMessages = alice.takeMessages();
  const bobMessages = bob.takeMessages();
  assert.deepEqual(bobMessages.pop(), guestNameUpdate("Bob"));
  const start = [
    "new-player", "players", "start-game", "turn", "update-board", "update-score",
  ];
  const guestTokens = new Set();
  for (const [messages, name] of [[aliceMessages, "Player 1"], [bobMessages, "Bob"]]) {
    assert.deepEqual(messages[0], { type: "rooms", rooms: [] });
    assert.deepEqual(types(messages).slice(-start.length), start);
    const { guestToken, ...newPlayer } = findMessage(messages, "new-player");
    assert.ok(typeof guestToken === "string" && guestToken.length > 16);
    guestTokens.add(guestToken);
    assert.deepEqual(newPlayer, {
      type: "new-player", name, roomId, roomName,
    });
    const { letters } = findMessage(messages, "update-letters");
    assert.equal(letters.length, 7);
    assert.ok(letters.every(({ place }) => place === `player-${name}`));
    assert.equal(findMessage(messages, "remaining-letters").remainingLetters, 86);
  }
  assert.equal(guestTokens.size, 2);
  const { board } = findMessage(aliceMessages, "update-board");
  assert.equal(board.length, 15);
  assert.ok(board.every((row) => row.length === 15 && row.every(({ id }) => id === null)));

  const observer = connect(service);
  observer.command("join", { name: "Carol", roomId });
  assert.ok(observer.takeMessages().every(({ type }) => type === "error"));
  assert.deepEqual(alice.takeMessages(), []);
  assert.deepEqual(bob.takeMessages(), []);
  assert.equal(service.games.get(roomId).players.length, 2);
  assert.equal(service.games.get(roomId).status, "active");
  assert.deepEqual(lifecycleLogs(log), [
    created,
    creatorJoined,
    joinedLog(roomId, "Bob"),
    { event: "started", gameId: roomId },
  ]);
});

test("logs creation and immediate start of a solo game", (t) => {
  const log = t.mock.method(console, "log", () => {});
  const service = createGameService();
  const socket = connect(service, "Player 1");
  socket.command("create-solo-game", { lang: "en_GB" });
  const messages = socket.takeMessages();
  const { roomId } = findMessage(messages, "new-player");

  assert.equal(service.games.get(roomId).status, "active");
  assert.deepEqual(lifecycleLogs(log), [
    {
      event: "created", gameId: roomId, mode: "solo", language: "en_GB", requiredPlayers: 2,
    },
    joinedLog(roomId, "Player 1"),
    { event: "started", gameId: roomId },
  ]);
});

test("removes a waiting game after its last player leaves or disconnects", (t) => {
  const log = t.mock.method(console, "log", () => {});
  const service = createGameService();
  const first = connect(service, "Player 1");
  const second = connect(service, "Player 2");
  const third = connect(service, "Player 3");
  const firstTable = createTable(first, { playerCnt: 3 });
  second.takeMessages();
  const secondTable = createTable(second);
  assert.equal(secondTable.roomName, "Room 2");
  assert.notEqual(firstTable.roomId, secondTable.roomId);
  const initialLogs = lifecycleLogs(log).length;

  third.takeMessages();
  third.command("join", { roomId: firstTable.roomId });
  assert.equal(findMessage(third.takeMessages(), "registered").name, "Player 3");
  first.command("leave-room");
  assert.deepEqual(service.listLobby()[0], { ...firstTable, players: ["Player 3"] });
  const waitingMembership = [
    joinedLog(firstTable.roomId, "Player 3"),
    leftLog(firstTable.roomId, "Player 1"),
  ];
  assert.deepEqual(lifecycleLogs(log).slice(initialLogs), waitingMembership);

  third.disconnect();
  assert.ok(!service.games.get(firstTable.roomId));
  assert.deepEqual(service.listLobby(), [secondTable]);
  second.command("leave-room");
  assert.ok(!service.games.get(secondTable.roomId));
  assert.deepEqual(service.listLobby(), []);
  assert.deepEqual(lifecycleLogs(log).slice(initialLogs), [
    ...waitingMembership,
    leftLog(firstTable.roomId, "Player 3"),
    { event: "ended", gameId: firstTable.roomId },
    leftLog(secondTable.roomId, "Player 2"),
    { event: "ended", gameId: secondTable.roomId },
  ]);

  first.takeMessages();
  const nextTable = createTable(first);
  assert.equal(nextTable.roomName, "Room 1");
  assert.deepEqual(nextTable.players, ["Player 1"]);
  assert.notEqual(nextTable.roomId, firstTable.roomId);
  assert.notEqual(nextTable.roomId, secondTable.roomId);
  connect(service, "Player 3");
});

test("numbers new rooms above the highest remaining room after a room closes", () => {
  const service = createGameService();
  const first = connect(service);
  const second = connect(service);
  const third = connect(service);
  createTable(first);
  second.takeMessages();
  createTable(second);
  third.takeMessages();
  createTable(third);

  second.command("leave-room");
  assert.deepEqual(service.listLobby().map(({ roomName }) => roomName), ["Room 1", "Room 3"]);

  second.takeMessages();
  assert.equal(createTable(second).roomName, "Room 4");
});

test("keeps accepted guest names across games and ignores names on rejected requests", () => {
  const service = createGameService();
  const host = connect(service, "Player 1");
  const guest = connect(service, "Player 2");
  const firstTable = createTable(guest, { screenName: "  Ada  " }, "Ada");
  assert.deepEqual(firstTable.players, ["Ada"]);

  guest.command("create-game", { screenName: "Duplicate" });
  assert.ok(!types(guest.takeMessages()).includes("user-updated"));
  assert.deepEqual(service.listLobby(), [firstTable]);
  guest.command("leave-room");
  guest.takeMessages();

  host.takeMessages();
  const nextTable = createTable(host, { playerCnt: 3, screenName: "Byron" }, "Byron");
  guest.takeMessages();
  guest.command("join", { roomId: firstTable.roomId, screenName: "Missing game" });
  assert.ok(!types(guest.takeMessages()).includes("user-updated"));

  guest.command("join", { roomId: nextTable.roomId, screenName: "  " });
  const reusedName = guest.takeMessages();
  assert.deepEqual(types(reusedName), ["rooms", "registered"]);
  assert.equal(reusedName[1].name, "Ada");
  guest.command("leave-room");
  guest.takeMessages();

  guest.command("join", { roomId: nextTable.roomId, screenName: "  bYrOn  " });
  assert.deepEqual(guest.takeMessages(), [roomError("That screen name is already in use.")]);
  assert.deepEqual(service.listLobby(), [nextTable]);

  guest.command("create-game", { screenName: "  Mr. Scrabble  " });
  assert.deepEqual(guest.takeMessages(), [roomError("That screen name is reserved.")]);

  const finalTable = createTable(guest);
  assert.deepEqual(finalTable.players, ["Ada"]);
});

test("allocates the lowest free guest number and reserves numbered names for assignment", () => {
  const service = createGameService();
  const first = connect(service, "Player 1");
  const second = connect(service, "Player 2");
  const third = connect(service, "Player 3");

  createTable(first, { screenName: "Player 1" });
  second.takeMessages();
  second.command("create-game", { screenName: "pLaYeR  4" });
  assert.deepEqual(second.takeMessages(), [roomError("That screen name is reserved.")]);
  createTable(second, { screenName: "Rita" }, "Rita");

  connect(service, "Player 2");
  connect(service, "Player 4");
  third.disconnect();
  connect(service, "Player 3");
});

test("only checks explicit custom guest names against registered usernames", async () => {
  const lookups = [];
  const service = createGameService({
    accounts: {
      async hasUsername(username) {
        lookups.push(username);
        return username.toLowerCase() === "registered name";
      },
    },
  });
  const first = connect(service, "Player 1");
  const second = connect(service, "Player 2");
  const table = createTable(first);
  assert.deepEqual(lookups, []);
  second.takeMessages();

  second.command("join", { roomId: table.roomId, screenName: "rEgIsTeReD NaMe" });
  await second.waitFor("room-error");
  assert.deepEqual(second.takeMessages(), [roomError("That screen name is already in use.")]);
  assert.deepEqual(lookups, ["rEgIsTeReD NaMe"]);
  assert.deepEqual(service.listLobby(), [table]);

  second.command("join", { roomId: table.roomId, screenName: "Barb" });
  await second.waitFor("start-game");
  assert.equal(findMessage(second.takeMessages(), "new-player").name, "Barb");
  assert.deepEqual(lookups, ["rEgIsTeReD NaMe", "Barb"]);
  second.disconnect();

  const third = connect(service, "Player 2");
  third.command("create-game", { screenName: "barb" });
  assert.deepEqual(third.takeMessages(), [roomError("That screen name is already in use.")]);
  assert.equal(service.games.get(table.roomId).status, "active");
  assert.deepEqual(service.listLobby(), []);
  assert.deepEqual(lookups, ["rEgIsTeReD NaMe", "Barb"]);
});

test("prevents simultaneous guest claims on a custom name during the database check", async () => {
  let finishLookup;
  const lookup = new Promise((resolve) => { finishLookup = resolve; });
  const service = createGameService({ accounts: { hasUsername: () => lookup } });
  const first = connect(service, "Player 1");
  const second = connect(service, "Player 2");

  first.command("create-game", { screenName: "Robin" });
  second.command("create-game", { screenName: "robin" });
  finishLookup(false);

  assert.equal((await first.waitFor("registered")).name, "Robin");
  assert.deepEqual(await second.waitFor("room-error"), roomError("That screen name is already in use."));
  assert.equal(service.listLobby().length, 1);
  assert.deepEqual(service.listLobby()[0].players, ["Robin"]);
});

test("verifies an account before the first handshake and queues early commands", async () => {
  const account = { id: "account-42", username: "Account" };
  const request = { headers: { cookie: "session=example" } };
  let finishVerification;
  const verification = new Promise((resolve) => { finishVerification = resolve; });
  let checkedRequest;
  const service = createGameService({
    resolveRegisteredUser(receivedRequest) {
      if (!receivedRequest) return null;
      checkedRequest = receivedRequest;
      return verification;
    },
  });

  const socket = new TestSocket();
  const handshake = service.handleConnection(socket, request);
  socket.command("create-game", { lang: "en_GB", screenName: "Guest alias" });
  const guest = new TestSocket();
  await service.handleConnection(guest);
  guest.takeMessages();
  const guestTable = createTable(guest);
  assert.deepEqual(socket.takeMessages(), []);
  assert.deepEqual(service.listLobby(), [guestTable]);
  finishVerification(account);
  await handshake;
  await socket.waitFor("registered");

  assert.equal(checkedRequest, request);
  const messages = socket.takeMessages();
  assert.deepEqual(types(messages), ["connection-success", "rooms", "rooms", "registered"]);
  const [greeting, initialLobby, updatedLobby, registration] = messages;
  assert.deepEqual(greeting.user, { type: "registered", username: account.username });
  assert.deepEqual(initialLobby.rooms, [guestTable]);
  const accountTable = updatedLobby.rooms.find(({ roomId }) => roomId === registration.roomId);
  assert.deepEqual(accountTable.players, [account.username]);
  assert.equal(registration.name, account.username);
});

test("uses the verified identity for new seats and guards a registered seat on reconnect", (t) => {
  const log = t.mock.method(console, "log", () => {});
  const service = createGameService();
  const accountSocket = connect(service, "Player 1");
  const guest = connect(service, "Player 2");
  const guestTable = createTable(accountSocket, { screenName: "Guest alias" }, "Guest alias");
  assert.deepEqual(guestTable.players, ["Guest alias"]);
  const guestLogs = lifecycleLogs(log).length;

  const account = { id: "account-42", username: "Account" };
  service.setRegisteredUser(accountSocket, account);
  assert.deepEqual(findMessage(accountSocket.takeMessages(), "user-updated").user, {
    type: "registered", username: account.username,
  });
  assert.deepEqual(service.listLobby()[0].players, ["Guest alias"]);
  accountSocket.command("leave-room");
  accountSocket.takeMessages();
  assert.deepEqual(lifecycleLogs(log).slice(guestLogs), [
    leftLog(guestTable.roomId, "Guest alias"),
    { event: "ended", gameId: guestTable.roomId },
  ]);

  const accountLogStart = lifecycleLogs(log).length;
  const accountTable = createTable(accountSocket, { screenName: "Another alias" });
  assert.deepEqual(accountTable.players, [account.username]);
  assert.deepEqual(service.games.get(accountTable.roomId).players[0].user, {
    type: "registered", ...account,
  });
  assert.deepEqual(lifecycleLogs(log).slice(accountLogStart), [
    {
      event: "created", gameId: accountTable.roomId, mode: "multiplayer",
      language: "en_GB", requiredPlayers: 2,
    },
    joinedLog(accountTable.roomId, account.username, account.id),
  ]);
  const secondAccountSocket = connect(service);
  service.setRegisteredUser(secondAccountSocket, account);
  secondAccountSocket.takeMessages();
  secondAccountSocket.command("join", { roomId: accountTable.roomId });
  assert.deepEqual(secondAccountSocket.takeMessages(), [roomError("You are already in this table.")]);
  assert.deepEqual(service.listLobby(), [accountTable]);

  guest.takeMessages();
  guest.command("join", { roomId: accountTable.roomId });
  assert.equal(findMessage(guest.takeMessages(), "start-game").roomId, accountTable.roomId);
  const startedLogs = lifecycleLogs(log).length;
  accountSocket.disconnect();

  const replacement = connect(service);
  const reconnect = { roomId: accountTable.roomId, player: account.username };
  replacement.command("reconnect", reconnect);
  assert.deepEqual(types(replacement.takeMessages()), ["failed-to-reconnect"]);
  service.setRegisteredUser(replacement, { ...account, id: "other-account" });
  replacement.takeMessages();
  replacement.command("reconnect", reconnect);
  assert.deepEqual(types(replacement.takeMessages()), ["failed-to-reconnect"]);

  service.setRegisteredUser(replacement, account);
  replacement.takeMessages();
  replacement.command("reconnect", reconnect);
  assert.equal(findMessage(replacement.takeMessages(), "start-game").roomId, accountTable.roomId);

  replacement.command("leave-room");
  assert.deepEqual(lifecycleLogs(log).slice(startedLogs), [
    leftLog(accountTable.roomId, account.username),
    { event: "ended", gameId: accountTable.roomId },
  ]);
});

test("stages tiles from the active rack, rolls back rejected and canceled moves, and commits once", async () => {
  const { service, roomId, player, otherName, active, other } = startTable();
  const game = service.games.get(roomId);
  const tiles = seedRack(game, player, ["A", "T", "Q", "Z", ""]);
  const commandFields = { roomId, player };

  const foreignTile = game.allLetters.find(({ place }) => place === `player-${otherName}`);
  assert.doesNotThrow(() => active.emit("message", Buffer.from("{")));
  place(other, roomId, tiles.get("A"), 7);
  place(active, roomId, foreignTile, 7);
  place(active, roomId, tiles.get("A"), 15);
  other.command("turn", commandFields);
  assert.equal(game.playerInTurn, player);
  assert.equal(tiles.get("A").place, `player-${player}`);
  assert.equal(foreignTile.place, `player-${otherName}`);
  assert.ok(active.takeMessages().every(({ type }) => type === "error"));
  assert.ok(other.takeMessages().every(({ type }) => type === "error"));

  place(active, roomId, tiles.get(""), 7, { desiredLetter: "A" });
  const staged = active.takeMessages();
  assert.deepEqual(types(staged), ["update-letters", "update-board"]);
  assert.equal(findMessage(staged, "update-letters").letters.length, 6);
  assert.equal(findMessage(staged, "update-board").board[7][7].confirmed, false);

  active.command("cancel-turn", commandFields);
  const canceled = active.takeMessages();
  assert.deepEqual(types(canceled), ["update-board", "update-letters"]);
  assert.equal(findMessage(canceled, "update-board").board[7][7].id, null);
  const blank = findMessage(canceled, "update-letters").letters.find(({ isWild }) => isWild);
  assert.equal(blank.letter, "");
  assert.equal(blank.points, null);

  place(active, roomId, tiles.get("Q"), 7);
  place(active, roomId, tiles.get("Z"), 8);
  active.takeMessages();
  active.command("turn", commandFields);
  await active.waitFor("update-letters");
  const rejected = active.takeMessages();
  assert.deepEqual(types(rejected), ["update-board", "update-letters"]);
  assert.equal(findMessage(rejected, "update-board").board[7][7].id, null);
  assert.equal(findMessage(rejected, "update-letters").letters.length, 7);

  place(active, roomId, tiles.get("A"), 7);
  place(active, roomId, tiles.get("T"), 8);
  active.takeMessages();
  active.command("turn", commandFields);
  active.command("cancel-turn", commandFields);
  active.command("turn", commandFields);
  await active.waitFor("remaining-letters");

  const committed = active.takeMessages().filter(({ type }) => type !== "error");
  assert.deepEqual(types(committed), [
    "lastpacked", "update-score", "update-board", "turn", "update-letters", "remaining-letters",
  ]);
  assert.deepEqual(
    findMessage(committed, "lastpacked").lastPacked.map(({ letter }) => letter).sort(),
    ["A", "T"],
  );
  assert.deepEqual(findMessage(committed, "update-score").scores, { [player]: 4, [otherName]: 0 });
  const { board } = findMessage(committed, "update-board");
  assert.equal(board[7][7].confirmed, true);
  assert.equal(board[7][8].confirmed, true);
  assert.equal(findMessage(committed, "turn").player, otherName);
  assert.equal(findMessage(committed, "update-letters").letters.length, 7);
  assert.equal(findMessage(committed, "remaining-letters").remainingLetters, 84);
});

test("finishes on the last tile, settles scores, and frees players to join another table", async (t) => {
  const log = t.mock.method(console, "log", () => {});
  const { service, roomId, player, otherName, active, other } = startTable();
  const initialLogs = lifecycleLogs(log).length;
  const game = service.games.get(roomId);
  const [anchor, finalTile, unplayed] = ["A", "T", "Q"].map((letter) =>
    game.allLetters.find((tile) => tile.letter === letter),
  );
  anchor.place = "board-7-7";
  anchor.confirmed = true;
  finalTile.place = `player-${player}`;
  unplayed.place = `player-${otherName}`;
  game.allLetters = [anchor, finalTile, unplayed];
  game.players.find(({ name }) => name === otherName).score = 30;

  place(active, roomId, finalTile, 8);
  active.takeMessages();
  other.takeMessages();
  active.command("turn", { roomId, player });
  await active.waitFor("end-game");
  // The room service removes the game after the async turn handler returns.
  await setImmediate();

  const finalScores = { [player]: 12, [otherName]: 20 };
  for (const socket of [active, other]) {
    const messages = socket.takeMessages();
    assert.deepEqual(types(messages), [
      "lastpacked", "update-score", "update-board", "update-score", "end-game",
    ]);
    const [packed, turnScore, finalBoard, settledScore] = messages;
    assert.deepEqual(packed.lastPacked.map(({ id }) => id), [finalTile.id]);
    assert.deepEqual(turnScore.scores, { [player]: 2, [otherName]: 30 });
    assert.equal(finalBoard.board[7][8].confirmed, true);
    assert.deepEqual(settledScore.scores, finalScores);
  }
  assert.equal(game.status, "finished");
  assert.ok(!service.games.get(roomId));
  assert.deepEqual(lifecycleLogs(log).slice(initialLogs), [
    { event: "ended", gameId: roomId, scores: finalScores },
  ]);

  const nextTable = createTable(active);
  assert.deepEqual(nextTable.players, [player]);
  other.takeMessages();
  other.command("join", { roomId: nextTable.roomId });
  assert.equal(findMessage(other.takeMessages(), "start-game").roomId, nextTable.roomId);
});

test("reconnects to a running table, then shuffles, exchanges, and leaves", (t) => {
  const log = t.mock.method(console, "log", () => {});
  const { service, roomId, player, otherName, active, other, activeStart } = startTable();
  const initialLogs = lifecycleLogs(log).length;
  const game = service.games.get(roomId);
  const { guestToken } = findMessage(activeStart, "new-player");
  const rackBeforeDisconnect = findMessage(activeStart, "update-letters").letters;
  active.disconnect();
  other.takeMessages();

  const replacement = connect(service, "Player 3");
  replacement.command("reconnect", { roomId: String(roomId), player });
  assert.deepEqual(replacement.takeMessages(), [{ type: "failed-to-reconnect" }]);
  replacement.command("reconnect", { roomId: String(roomId), guestToken });
  const reconnect = replacement.takeMessages();
  assert.deepEqual(types(reconnect), [
    "user-updated", "start-game", "players", "update-board", "update-letters", "turn", "update-score", "lastpacked", "remaining-letters",
  ]);
  assert.deepEqual(reconnect[0], guestNameUpdate(player));
  assert.deepEqual(findMessage(reconnect, "update-letters").letters, rackBeforeDisconnect);
  assert.equal(findMessage(reconnect, "turn").player, player);
  other.takeMessages();

  replacement.command("shuffle", { roomId, player });
  const shuffled = replacement.takeMessages();
  assert.deepEqual(types(shuffled), ["update-letters"]);
  const sortedIds = (letters) => letters.map(({ id }) => id).sort((a, b) => a - b);
  assert.deepEqual(sortedIds(shuffled[0].letters), sortedIds(rackBeforeDisconnect));
  assert.deepEqual(other.takeMessages(), []);

  replacement.command("change-all-letters", { roomId, player });
  const exchanged = replacement.takeMessages();
  assert.deepEqual(types(exchanged), ["update-letters", "remaining-letters", "turn"]);
  assert.equal(findMessage(exchanged, "update-letters").letters.length, 7);
  assert.equal(findMessage(exchanged, "remaining-letters").remainingLetters, 86);
  assert.equal(findMessage(exchanged, "turn").player, otherName);
  other.takeMessages();

  replacement.command("leave-room");
  const canceled = [{ type: "room-canceled", playerName: player }, { type: "rooms", rooms: [] }];
  assert.deepEqual(replacement.takeMessages(), canceled);
  assert.deepEqual(other.takeMessages(), canceled);
  assert.equal(game.status, "canceled");
  assert.ok(!service.games.get(roomId));
  assert.deepEqual(lifecycleLogs(log).slice(initialLogs), [
    leftLog(roomId, player),
    { event: "ended", gameId: roomId },
  ]);
});

test("removes an active game after the reconnect deadline and keeps a reconnected game", async (t) => {
  const log = t.mock.method(console, "log", () => {});
  const service = createGameService({ reconnectTimeoutMs: 20 });
  const returning = startTable(service);
  const abandoned = startTable(service);
  const initialLogs = lifecycleLogs(log).length;
  const game = service.games.get(abandoned.roomId);
  const { guestToken } = findMessage(returning.activeStart, "new-player");

  returning.active.disconnect();
  abandoned.active.disconnect();
  assert.equal(service.games.get(abandoned.roomId), game);
  assert.equal(game.status, "active");

  const replacement = connect(service);
  replacement.command("reconnect", { roomId: returning.roomId, guestToken });
  assert.equal(findMessage(replacement.takeMessages(), "start-game").roomId, returning.roomId);
  assert.deepEqual(await abandoned.other.waitFor("room-canceled"), {
    type: "room-canceled", playerName: abandoned.player,
  });

  assert.equal(game.status, "canceled");
  assert.equal(service.games.get(abandoned.roomId), undefined);
  assert.equal(service.games.get(returning.roomId).status, "active");
  assert.deepEqual(lifecycleLogs(log).slice(initialLogs), [
    leftLog(abandoned.roomId, abandoned.player),
    { event: "ended", gameId: abandoned.roomId },
  ]);
});
