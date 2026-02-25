const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const pool = require("../src/config/db");

const SALT_ROUNDS = 10;

async function register(req, res) {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email and password are required",
      });
    }

    const trimmedEmail = String(email).trim().toLowerCase();
    const hashedPassword = await bcrypt.hash(String(password), SALT_ROUNDS);

    await pool.query(
      `INSERT INTO users (full_name, email, password)
       VALUES ($1, $2, $3)`,
      [String(name).trim(), trimmedEmail, hashedPassword]
    );

    return res.status(201).json({
      success: true,
      message: "Registration successful",
    });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "Email already registered",
      });
    }
    console.error("Register error:", err);
    return res.status(500).json({
      success: false,
      message: "Registration failed",
    });
  }
}

async function login(req, res) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const trimmedEmail = String(email).trim().toLowerCase();

    const result = await pool.query(
      `SELECT id, full_name, email, password, created_at
       FROM users
       WHERE email = $1`,
      [trimmedEmail]
    );

    const user = result.rows[0];
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    const match = await bcrypt.compare(String(password), user.password);
    if (!match) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    const JWT_SECRET = process.env.JWT_SECRET || "videoconferencingsecret";
    const token = jwt.sign(
      { userId: user.id, email: user.email },
      JWT_SECRET,
      { expiresIn: "7d" }
    );

    const { password: _, ...userInfo } = user;

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      user: userInfo,
    });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({
      success: false,
      message: "Login failed",
    });
  }
}

function me(req, res) {
  return res.status(200).json({
    success: true,
    user: { id: req.user.userId, email: req.user.email },
  });
}

module.exports = {
  register,
  login,
  me,
};
