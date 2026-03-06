require("dotenv").config();
const { Pool } = require("pg");
const fs = require("fs");
const path = require("path");

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function run() {
    const sql = fs.readFileSync(path.join(__dirname, "meeting_transcripts_table.sql"), "utf8");
    await pool.query(sql);
    console.log("✅ meeting_transcripts table created");
    await pool.end();
}

run().catch((e) => { console.error("❌", e.message); process.exit(1); });
