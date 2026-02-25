/**
 * Ensures the database from DATABASE_URL exists. Connects to "postgres" and creates it if missing.
 * Run once: node ensure-db.js
 */
require("dotenv").config();
const { Pool } = require("pg");

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL not set");
  process.exit(1);
}

// Connect to default "postgres" database to create the target DB
const dbName = url.split("/").pop() || "postgres";
const baseUrl = url.replace(/\/[^/]*$/, "") + "/postgres";

const pool = new Pool({ connectionString: baseUrl });

const usersTableSql = `
  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    full_name VARCHAR(255),
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
`;

async function ensureDb() {
  try {
    const res = await pool.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [dbName]
    );
    if (res.rows.length === 0) {
      await pool.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
      console.log(`Database "${dbName}" created.`);
    } else {
      console.log(`Database "${dbName}" already exists.`);
    }
    await pool.end();

    const targetPool = new Pool({ connectionString: url });
    await targetPool.query(usersTableSql);
    console.log("Users table ready.");
    await targetPool.end();
  } catch (err) {
    console.error("Error:", err.message);
    process.exit(1);
  }
}

ensureDb();
