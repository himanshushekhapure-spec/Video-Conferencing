/**
 * db.js — Database connections
 *
 * Exports:
 *   - module.exports        → pg Pool (default, backwards-compatible for raw SQL services)
 *   - module.exports.prisma → Prisma 7 client (via @prisma/adapter-pg)
 *
 * New code should prefer `prisma` for type-safe queries.
 * Existing raw-SQL services using `pool.query(...)` keep working as-is.
 */
// dotenv is loaded once in server.js (entry point) — do NOT call it again here
const { Pool } = require("pg");
const prisma = require("./prisma");

// ── Raw pg Pool (default export — backwards-compatible) ───────────────────────
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

pool.on("error", (err) => {
  console.error("[db] Unexpected pg pool error:", err.message);
});

module.exports = pool;
module.exports.prisma = prisma;
