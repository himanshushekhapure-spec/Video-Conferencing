/**
 * prisma.js — Prisma 7 Client Singleton
 *
 * Prisma 7 requires a driver adapter to connect to PostgreSQL.
 * We use @prisma/adapter-pg (PrismaPg) which wraps a `pg` Pool.
 *
 * IMPORTANT: The globalThis singleton pattern is ONLY for Next.js hot-reloads.
 * In a plain Node.js server process (like this one) we always create a fresh
 * client per process. Caching across processes leads to stale Pool connections
 * that fail with P1000 (auth) or P1001 (ECONNREFUSED) errors at query time.
 *
 * Docs: https://www.prisma.io/docs/orm/reference/prisma-client-reference#adapter
 */
// dotenv is loaded once in server.js (entry point) — do NOT call it again here
const { Pool } = require("pg");
const { PrismaPg } = require("@prisma/adapter-pg");
const { PrismaClient } = require("@prisma/client");

function createPrismaClient() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error(
      "[prisma] DATABASE_URL is not set. Check your .env file.\n" +
      "[prisma] Expected format: postgresql://USER:PASSWORD@HOST:PORT/DATABASE"
    );
  }

  const pool = new Pool({ connectionString: dbUrl });

  // Surface pool-level auth/connection errors early
  pool.on("error", (err) => {
    console.error("[prisma] pg pool error:", err.message);
  });

  const adapter = new PrismaPg(pool);

  return new PrismaClient({
    adapter,
    log: ["error", "warn"],
  });
}

// Always create a fresh client per process — do NOT use globalThis caching here.
// The globalThis pattern is for Next.js where module code re-runs on hot-reload;
// in a Node.js server each process starts fresh anyway.
const prisma = createPrismaClient();

module.exports = prisma;
