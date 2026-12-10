const WebSocket = require("ws");
const Game = require("./game");
// import { exec } from 'child_process';

const cors = require("cors");
const express = require("express");
const http = require("http");
const app = express();
app.use(cors());

const PORT = process.env.PORT || 3000;

const server = http.createServer(app); // Create HTTP server
const wss = new WebSocket.Server({ server }); // Attach WebSocket to HTTP server

const {
  getNextPlayer,
  shuffle,
  remainingLetters,
  removeRoomById,
} = require("./utils");

const { buildBoard, someUnconfirmed } = require("./gameTools");
const { turn } = require("./websocket/turn");
const { surrender } = require("./websocket/surrender");

const { changeLetters } = require("./websocket/changeLetters");

const { bot_turn } = require("./bot/bot");
const { checkWordWithHunspell } = require("./hunspell");
// Call the Python script

const { rooms } = require("./state");

function getAvailableRooms() {
  return rooms
    .filter((room) => room.players.length < room.requiredPlayers)
    .map((room) => ({
      roomId: room.roomId,
      roomName: room.roomName,
      language: room.language,
      players: room.players.map((p) => p.name),
      requiredPlayers: room.requiredPlayers,
    }));
}

const trackedConnections = new Set();

function addTrackedConnection(ws) {
  trackedConnections.add({ ws, roomId: null, name: null });
}

function removeTrackedConnection(ws) {
  for (const connection of trackedConnections) {
    if (connection.ws === ws) {
      trackedConnections.delete(connection);
      break;
    }
  }
}

function updateTrackedConnection(ws, updates) {
  for (const connection of trackedConnections) {
    if (connection.ws === ws) {
      Object.assign(connection, updates);
      return;
    }
  }
}

function cleanupDisconnectedWs(ws) {
  rooms.forEach((room) => {
    if (room.isOn) {
      return;
    }

    const playerIndex = room.players.findIndex((p) => p.ws === ws);
    if (playerIndex !== -1) {
      room.players.splice(playerIndex, 1);
    }
  });
}

app.get("/rooms", (req, res) => {
  res.json(getAvailableRooms());
});

function broadcastAvailableRooms() {
  trackedConnections.forEach((connection) => {
    if (connection.ws.readyState !== WebSocket.OPEN) {
      cleanupDisconnectedWs(connection.ws);
      trackedConnections.delete(connection);
      return;
    }
    connection.ws.send(
      JSON.stringify({
        type: "rooms",
        rooms: getAvailableRooms(),
      }),
    );
  });
}

wss.on("connection", (ws) => {
  // const connectionId = Math.random().toString(36).substring(7);
  // console.log(`[${connectionId}] NEW CONNECTION from:`, {
  //   ip: ws._socket?.remoteAddress,
  //   port: ws._socket?.remotePort,
  //   timestamp: new Date().toISOString()
  // });
  // console.log(`[${connectionId}] Total connections now:`, trackedConnections.size);

  addTrackedConnection(ws);

  ws.on("close", () => {
    console.log("closing");
    // console.log(ws.readyState);
    const connection = Array.from(trackedConnections).find((c) => c.ws === ws);

    if (connection && connection.roomId) {
      const room = rooms.find((r) => r.roomId === connection.roomId);

      if (room) {
        const playerIndex = room.players.findIndex(
          (p) => p.name === connection.name,
        );
        if (playerIndex !== -1 && !room.isOn) {
          room.players.splice(playerIndex, 1);
        }
      }
    }
    cleanupDisconnectedWs(ws);
    removeTrackedConnection(ws);
    broadcastAvailableRooms();
  });
  console.log("Client connected:", {
    remoteAddress: ws._socket?.remoteAddress,
    readyState: ws.readyState,
  });
  ws.send(
    JSON.stringify({
      type: "connection-success",
      message: "Connected to server",
    }),
  );
  ws.send(
    JSON.stringify({
      type: "rooms",
      rooms: getAvailableRooms(),
    }),
  );

  ws.on("message", (message) => {
    // console.log(
    //   rooms.map((room) => ({
    //     roomId: room.roomId,
    //     playerInTurn: room.playerInTurn,
    //   })),
    // );

    const data = JSON.parse(message);
    console.log(data);

    const room = rooms.find((r) => r.roomId === Number(data.roomId));
    const player = room
      ? room.players.find((p) => p.name === data.player)
      : null;
    const name = data.name;
    const newRoomId =
      rooms.reduce((max, room) => {
        return room.roomId > max ? room.roomId : max;
      }, 0) + 1;

    switch (data.type) {
      case "create-solo-game": {
        const new_solo_room = new Game(
          newRoomId,
          `Room ${newRoomId}`,
          2,
          data.lang,
          data.difficulty,
        );
        rooms.push(new_solo_room);

        const solo_player = {
          name: `Player`,
          ws,
          score: 0,
          surrendered: false,
        };

        new_solo_room.players.push(solo_player);
        new_solo_room.players.push({
          name: "Mr. Scrabble",
          ws: null,
          score: 0,
          surrendered: false,
        });
        updateTrackedConnection(ws, {
          roomId: new_solo_room.roomId,
          name: solo_player.name,
        });

        new_solo_room.startGame();

        if (new_solo_room.playerInTurn === "Mr. Scrabble") {
          bot_turn(new_solo_room);
        }
        break;
      }

      case "create-game":
        rooms.push(
          new Game(
            newRoomId,
            name || `Room ${newRoomId}`,
            data.playerCnt,
            data.lang,
          ),
        );
        broadcastAvailableRooms();

        break;

      case "join":
        if (name === "Mr. Scrabble") {
          break;
        }

        // Check if this ws connection is already registered in a room
        let alreadyJoinedRoom = null;
        let alreadyJoinedPlayer = null;

        for (const existingRoom of rooms) {
          for (const player of existingRoom.players) {
            if (player.ws === ws) {
              alreadyJoinedRoom = existingRoom;
              alreadyJoinedPlayer = player;
              break;
            }
          }
          if (alreadyJoinedRoom) break;
        }

        if (alreadyJoinedRoom) {
          // ws.send(
          //   JSON.stringify({
          //     type: "already-joined",
          //     roomName: alreadyJoinedRoom.roomName,
          //     roomId: alreadyJoinedRoom.roomId,
          //     playerName: alreadyJoinedPlayer.name,
          //   }),
          // );
          break;
        }
        let playerCount = room.players.filter((p) => p.name === name).length;
        let newName = name;
        if (playerCount > 0) {
          newName = `${name} ${playerCount + 1}`;
        }
        const newPlayer = {
          id: room.roomName + "-" + (room.players.length + 1),
          name: newName || `Player ${room.players.length + 1}`,
          ws,
          score: 0,
          surrendered: false,
        };

        room.players.push(newPlayer);
        updateTrackedConnection(ws, {
          roomId: room.roomId,
          name: newPlayer.name,
        });

        broadcastAvailableRooms();

        if (room.players.length === room.requiredPlayers) {
          room.startGame();
        } else {
          newPlayer.ws.send(
            JSON.stringify({
              type: "registered",
              name: newPlayer.name,
              roomId: room.roomId,
              roomName: room.roomName,
            }),
          );
        }
        break;
      case "leave-room":
        // Find the room/player owning this websocket connection.
        let joinedRoom = null;
        let joinedPlayer = null;

        for (const existingRoom of rooms) {
          for (const existingPlayer of existingRoom.players) {
            if (existingPlayer.ws === ws) {
              joinedRoom = existingRoom;
              joinedPlayer = existingPlayer;
              break;
            }
          }
          if (joinedRoom) break;
        }

        if (!joinedRoom || !joinedPlayer) {
          break;
        }

        if (!joinedRoom.isOn) {
          const joinedPlayerIndex = joinedRoom.players.findIndex(
            (p) => p.ws === ws,
          );

          if (joinedPlayerIndex !== -1) {
            joinedRoom.players.splice(joinedPlayerIndex, 1);
          }

          updateTrackedConnection(ws, {
            roomId: null,
            name: null,
          });

          broadcastAvailableRooms();
          break;
        }

        joinedRoom.broadcast({
          type: "room-canceled",
          // roomId: joinedRoom.roomId,
          playerName: joinedPlayer.name,
        });

        joinedRoom.players.forEach((p) => {
          if (p.ws) {
            updateTrackedConnection(p.ws, {
              roomId: null,
              name: null,
            });
          }
        });

        removeRoomById(joinedRoom.roomId);
        broadcastAvailableRooms();
        break;
      case "reconnect":
        if (player) {
          player.ws = ws; // Reassign the WebSocket connectionn
          updateTrackedConnection(ws, {
            roomId: room.roomId,
            name: player.name,
          });

          if (!room.isOn) {
            broadcastAvailableRooms();
            player.ws.send(
              JSON.stringify({
                type: "failed-to-reconnect",
              }),
            );
            break;
          }
          player.ws.send(
            JSON.stringify({
              type: "start-game",
              roomId: room.roomId,
            }),
          );

          room.broadcast({
            type: "players",
            players: room.players.map((p) => p.name),
            requiredPlayers: room.requiredPlayers,
          });
          room.broadcast({
            type: "update-board",
            board: buildBoard(room.allLetters),
          });

          room.sendLetters();
          room.broadcast({
            type: "turn",
            player: room.playerInTurn,
          });
          room.broadcast({
            type: "update-score",
            scores: room.players.reduce((acc, player) => {
              acc[player.name] = player.score;
              return acc;
            }, {}),
          });
          room.broadcast({
            type: "lastpacked",
            lastPacked: room.lastPacked,
          });
          room.broadcast({
            type: "remaining-letters",
            remainingLetters: remainingLetters(room.allLetters).length,
          });
        } else {
          // Handle new player joining logic
        }
        break;
      case "cancel-turn":
        room.allLetters.forEach((letter) => {
          if (letter.place.startsWith("board") && !letter.confirmed) {
            letter.place = `player-${data.player}`;
            if (letter.isWild) {
              letter.letter = "";
              letter.points = null;
            }
          }
        });

        room.broadcast({
          type: "update-board",
          board: buildBoard(room.allLetters),
        });
        room.sendLetters();
        break;

      case "turn":
        turn(room, player);
        break;

      case "update-board-cell":
        const { rowIndex, colIndex, id, desiredLetter } = data;
        const theLetter = room.allLetters.find((l) => l.id === Number(id));

        // Check if thers a letter there already
        if (
          room.allLetters.find(
            (l) => l.place === `board-${rowIndex}-${colIndex}`,
          )
        ) {
          break;
        }

        if (desiredLetter) {
          const matchingLetter = room.allLetters.filter(
            (l) => l.letter === desiredLetter,
          )[0];

          if (!matchingLetter) {
            break;
          }

          theLetter.points = matchingLetter.points;
          theLetter.letter = desiredLetter;

          // theLetter["isWid"] = true;
        }
        theLetter.place = `board-${rowIndex}-${colIndex}`;
        room.sendLetters();

        room.broadcast({
          type: "update-board",
          board: buildBoard(room.allLetters),
        });

        break;
      case "change-all-letters":
        changeLetters(room, player);

        if (room.playerInTurn === "Mr. Scrabble") {
          bot_turn(room);
        }

      case "shuffle":
        if (someUnconfirmed(room.allLetters)) {
          break;
        }
        const playerLetters = room.allLetters.filter(
          (letter) => letter.place === `player-${player.name}`,
        );

        shuffle(playerLetters);
        player.ws.send(
          JSON.stringify({
            type: "update-letters",
            letters: playerLetters,
          }),
        );
        break;
      case "surrender":
        surrender(room, player);
        if (room.playerInTurn === "Mr. Scrabble") {
          bot_turn(room);
        }
        ``;
    }
  });
});
server.listen(PORT, () => {
  console.log(`Server is listening on port ${PORT}`);
});

// checkWordWithHunspell("dalműét", "hu_HU").then((e) => {
//   console.log(e);
// });
module.exports = { rooms };
