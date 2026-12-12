const { join } = require("node:path");
const { Pool } = require("pg");

require("dotenv").config({ path: join(__dirname, "..", ".env"), quiet: true });

function hasDatabaseConfig() {
  const { DATABASE_URL, SCRABBLE_DB_HOST, SCRABBLE_DB_PASSWORD } = process.env;
  return Boolean(DATABASE_URL || SCRABBLE_DB_HOST || SCRABBLE_DB_PASSWORD);
}

function databaseConfig() {
  const { DATABASE_URL, SCRABBLE_DB_HOST, SCRABBLE_DB_PORT, SCRABBLE_DB_PASSWORD } = process.env;
  if (DATABASE_URL) {
    return { connectionString: DATABASE_URL, connectionTimeoutMillis: 3000 };
  }
  if (!SCRABBLE_DB_PASSWORD) {
    throw new Error("Set SCRABBLE_DB_PASSWORD in .env or supply DATABASE_URL.");
  }

  return {
    host: SCRABBLE_DB_HOST || "127.0.0.1",
    port: SCRABBLE_DB_PORT || 5434,
    database: "scrabble",
    user: "scrabble_app",
    password: SCRABBLE_DB_PASSWORD,
    connectionTimeoutMillis: 3000,
  };
}

function createDatabasePool() {
  const pool = new Pool({ ...databaseConfig(), max: 4 });
  pool.on("error", (error) => {
    console.error("Idle PostgreSQL connection failed", error.code || error.message);
  });
  return pool;
}

module.exports = { createDatabasePool, databaseConfig, hasDatabaseConfig };
