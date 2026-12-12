const { join } = require("node:path");
const { databaseConfig } = require("./pool");

async function migrateDatabase() {
  const { runner } = await import("node-pg-migrate");
  await runner({
    databaseUrl: databaseConfig(),
    dir: join(__dirname, "..", "migrations"),
    direction: "up",
    migrationsTable: "pgmigrations",
    advisoryLockMode: "wait",
    singleTransaction: true,
  });
}

if (require.main === module) {
  migrateDatabase().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { migrateDatabase };
