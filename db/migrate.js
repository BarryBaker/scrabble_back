const { join } = require("node:path");
const { databaseConfig } = require("./pool");

async function migrate() {
  const { runner } = await import("node-pg-migrate");
  await runner({
    databaseUrl: databaseConfig(),
    dir: join(__dirname, "..", "migrations"),
    direction: "up",
    migrationsTable: "pgmigrations",
  });
}

migrate().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
