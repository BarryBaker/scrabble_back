const WebSocket = require("ws");

function send(socket, message) {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

function bindSocket(socket, { onMessage, onClose, onError }) {
  socket.on("close", onClose);
  socket.on("error", onError);
  socket.on("message", async (message) => {
    let data;
    try {
      data = JSON.parse(message);
    } catch {
      send(socket, { type: "error", message: "Invalid WebSocket message." });
      return;
    }

    if (!data || typeof data.type !== "string") {
      send(socket, { type: "error", message: "Invalid WebSocket message." });
      return;
    }

    try {
      await onMessage(data);
    } catch (error) {
      onError(error);
      send(socket, { type: "error", message: "The server could not process that action." });
    }
  });
}

module.exports = { bindSocket, send };
