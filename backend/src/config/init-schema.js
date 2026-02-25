const fs = require("fs");
const path = require("path");
const pool = require("./db");

const schemaPath = path.join(__dirname, "schema.sql");
const schema = fs.readFileSync(schemaPath, "utf8");

async function initSchema() {
  try {
    await pool.query(schema);
    console.log("Schema initialized (users table ready)");
  } catch (err) {
    console.error("Schema init error:", err.message);
    throw err;
  }
}

module.exports = { initSchema };
