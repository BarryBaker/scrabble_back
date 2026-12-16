const { playBotTurn } = require("../bot");
const { DEFAULT_LANGUAGE, hasLanguage } = require("../languages");
const { bindSocket, send } = require("../websocket/connection");
const { isReservedBotName } = require("../websocket/users");
const { RoomStore } = require("./store");

const GAME_ACTIONS = new Map([
  ["update-board-cell", (room, player, data) => room.placeTile(player, data)],
  ["cancel-turn", (room, player) => room.packBackLetters(player.name)],
  ["turn", (room, player) => room.submitTurn(player)],
  ["change-all-letters", (room, player) => room.exchangeLetters(player)],
  ["shuffle", (room, player) => room.shuffleRack(player)],
  ["surrender", (room, player) => room.surrender(player)],
]);

function createRoomService({ onError = console.error } = {}) {
  const rooms = new RoomStore((player, message) => send(player.ws, message));
  const connections = new Map();

  function broadcastAvailableRooms() {
    const message = { type: "rooms", rooms: rooms.available() };
    for (const socket of connections.keys()) send(socket, message);
  }

  function addPlayer(room, name, socket = null) {
    const player = { name, ws: socket, score: 0, surrendered: false };
    room.players.push(player);
    if (socket) connections.set(socket, { room, player });
    return player;
  }

  function removeWaitingPlayer(room, player) {
    room.players.splice(room.players.indexOf(player), 1);
    player.ws = null;
  }

  function removeRoom(room) {
    for (const player of room.players) {
      if (connections.has(player.ws)) connections.set(player.ws, null);
      player.ws = null;
    }
    rooms.remove(room.roomId);
  }

  function continueGame(room) {
    if (!room.isOn) {
      removeRoom(room);
      return;
    }
    if (room.playerInTurn !== room.botName) return;

    playBotTurn(room);
    if (!room.isOn) {
      removeRoom(room);
    } else if (room.playerInTurn === room.botName) {
      // When the bot is the only player left, yield between its turns.
      setImmediate(() => {
        try {
          if (room.isOn) continueGame(room);
        } catch (error) {
          onError(error);
        }
      });
    }
  }

  function createRoom(socket, data, solo) {
    if (solo && connections.get(socket)) return;
    const language = data.lang === undefined ? DEFAULT_LANGUAGE : data.lang;
    const requiredPlayers =
      solo || data.playerCnt === undefined ? 2 : Number(data.playerCnt);
    if (
      !hasLanguage(language) ||
      !Number.isSafeInteger(requiredPlayers) ||
      requiredPlayers < 2
    ) {
      send(socket, {
        type: "error",
        message: "Choose a supported language and at least two players.",
      });
      return;
    }

    const room = rooms.create({
      name: !solo && typeof data.name === "string" ? data.name : undefined,
      requiredPlayers,
      language,
      difficulty: data.difficulty,
    });

    if (solo) {
      addPlayer(room, "Player", socket);
      addPlayer(room, room.botName);
      room.startGame();
      continueGame(room);
    } else {
      broadcastAvailableRooms();
    }
  }

  function joinRoom(socket, room, name) {
    if (connections.get(socket) || (typeof name === "string" && isReservedBotName(name))) return;
    if (!room || room.isOn || room.players.length >= room.requiredPlayers)
      return;

    const baseName =
      typeof name === "string" && name
        ? name
        : `Player ${room.players.length + 1}`;
    const usedNames = new Set(room.players.map((player) => player.name));
    let playerName = baseName;
    for (let suffix = 2; usedNames.has(playerName); suffix++) {
      playerName = `${baseName} ${suffix}`;
    }

    addPlayer(room, playerName, socket);
    broadcastAvailableRooms();
    if (room.players.length === room.requiredPlayers) {
      room.startGame();
    } else {
      send(socket, {
        type: "registered",
        name: playerName,
        roomId: room.roomId,
        roomName: room.roomName,
      });
    }
  }

  function leaveRoom(socket) {
    const membership = connections.get(socket);
    if (!membership) return;

    const { room, player } = membership;
    if (room.isOn) {
      room.isOn = false;
      room.broadcast({ type: "room-canceled", playerName: player.name });
      removeRoom(room);
    } else {
      removeWaitingPlayer(room, player);
      connections.set(socket, null);
    }
    broadcastAvailableRooms();
  }

  function reconnect(socket, room, name) {
    const player = room?.players.find((candidate) => candidate.name === name);
    const membership = connections.get(socket);
    if (
      !room?.isOn ||
      !player ||
      name === room.botName ||
      (membership && membership.player !== player)
    ) {
      send(socket, { type: "failed-to-reconnect" });
      return;
    }

    if (connections.has(player.ws)) connections.set(player.ws, null);
    player.ws = socket;
    connections.set(socket, { room, player });
    room.sendReconnectState(player);
  }

  async function handleMessage(socket, data) {
    if (!connections.has(socket)) return;
    const room = rooms.get(Number(data.roomId));
    switch (data.type) {
      case "create-game":
        return createRoom(socket, data, false);
      case "create-solo-game":
        return createRoom(socket, data, true);
      case "join":
        return joinRoom(socket, room, data.name);
      case "leave-room":
        return leaveRoom(socket);
      case "reconnect":
        return reconnect(socket, room, data.player);
    }

    const action = GAME_ACTIONS.get(data.type);
    const membership = connections.get(socket);
    if (!action || !room || membership?.room !== room) return;
    const { player } = membership;
    if (data.player !== undefined && data.player !== player.name) return;
    if (!room.canAct(player)) return;

    const advanced = await action(room, player, data);
    if (advanced && rooms.get(room.roomId) === room) continueGame(room);
  }

  function handleConnection(socket) {
    connections.set(socket, null);
    bindSocket(socket, {
      onMessage: (data) => handleMessage(socket, data),
      onClose: () => {
        const membership = connections.get(socket);
        connections.delete(socket);
        if (membership) {
          const { room, player } = membership;
          if (room.isOn) player.ws = null;
          else removeWaitingPlayer(room, player);
        }
        broadcastAvailableRooms();
      },
      onError,
    });
    // console.log("New connection established");
    // console.log("All connections:", Array.from(connections.entries()));

    send(socket, {
      type: "connection-success",
      message: "Connected to server",
    });
    send(socket, { type: "rooms", rooms: rooms.available() });
  }

  return { handleConnection, rooms };
}

module.exports = { createRoomService };
