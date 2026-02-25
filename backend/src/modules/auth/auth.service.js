const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const pool = require("../../config/db");

const SALT_ROUNDS = 10;
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.warn("JWT_SECRET not set in .env — using fallback for development only");
}
const JWT_SECRET_OR_FALLBACK = JWT_SECRET || "default-secret-change-me";

function sanitizeUser(row) {
  if (!row) return null;
  const { password, ...user } = row;
  return user;
}

async function register({ email, password, fullName }) {
  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

  try {
    const result = await pool.query(
      `INSERT INTO users (email, password, full_name)
       VALUES ($1, $2, $3)
       RETURNING id, email, full_name, created_at`,
      [email.trim().toLowerCase(), hashedPassword, fullName?.trim() || null]
    );

    const user = sanitizeUser(result.rows[0]);
    const token = jwt.sign(
      { userId: user.id, email: user.email },
      JWT_SECRET_OR_FALLBACK,
      { expiresIn: "7d" }
    );

    return { user, token };
  } catch (err) {
    if (err.code === "23505") {
      const error = new Error("Email already registered");
      error.code = "DUPLICATE_EMAIL";
      throw error;
    }
    throw err;
  }
}

async function login(email, password) {
  const result = await pool.query(
    `SELECT id, email, full_name, password, created_at
     FROM users
     WHERE email = $1`,
    [email.trim().toLowerCase()]
  );

  const row = result.rows[0];
  if (!row) {
    const error = new Error("Invalid email or password");
    error.code = "INVALID_CREDENTIALS";
    throw error;
  }

  const match = await bcrypt.compare(password, row.password);
  if (!match) {
    const error = new Error("Invalid email or password");
    error.code = "INVALID_CREDENTIALS";
    throw error;
  }

  const user = sanitizeUser(row);
  const token = jwt.sign(
    { userId: user.id, email: user.email },
    JWT_SECRET_OR_FALLBACK,
    { expiresIn: "7d" }
  );

  return { user, token };
}

module.exports = {
  register,
  login,
};
