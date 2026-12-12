const { createDatabasePool } = require("./pool");

async function checkDatabase() {
  const pool = createDatabasePool();
  try {
    const result = await pool.query(`
      SELECT current_database() AS name,
             to_regclass('scrabble.users') IS NOT NULL AS migrated
    `);
    const database = result.rows[0];
    if (!database.migrated) {
      throw new Error("Scrabble users table is missing. Run npm run db:migrate.");
    }

    const [, , read] = await pool.query(`
      CREATE TEMP TABLE connection_check (value integer NOT NULL) ON COMMIT DROP;
      INSERT INTO connection_check (value) VALUES (1);
      SELECT value FROM connection_check;
    `);
    if (read.rows[0]?.value !== 1) {
      throw new Error("PostgreSQL read/write check failed.");
    }

    console.log(`PostgreSQL read/write check passed for ${database.name}.`);
  } finally {
    await pool.end();
  }
}

checkDatabase().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
