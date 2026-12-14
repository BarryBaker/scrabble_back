const http = require("node:http");
const cors = require("cors");
const express = require("express");
const { WebSocketServer } = require("ws");
const { createGameService } = require("./src/game/service");

function createServer(options) {
  const { handleConnection, games, listLobby, setRegisteredUser } = createGameService(options);
  const app = express();
  app.use(cors());
  app.get("/rooms", (_request, response) => response.json(listLobby()));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server });
  wss.on("connection", handleConnection);
  return { server, wss, games, setRegisteredUser };
}

if (require.main === module) {
  start().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

async function start() {
  const { createDatabasePool, hasDatabaseConfig } = require("./db/pool");
  const { migrateDatabase } = require("./db/migrate");
  const { createAccountService } = require("./src/accounts/service");
  const { createGameHistory } = require("./src/game/history");

  let pool;
  if (hasDatabaseConfig()) {
    await migrateDatabase();
    pool = createDatabasePool();
  }

  const { server } = createServer({
    accounts: pool && createAccountService(pool),
    history: pool && createGameHistory(pool),
  });
  if (pool) server.once("close", () => { void pool.end(); });
  const port = process.env.PORT || 3000;
  server.listen(port, () => {
    console.log(`Server is listening on port ${server.address().port}`);
  });
}

module.exports = { createServer };
