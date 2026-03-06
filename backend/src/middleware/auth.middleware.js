/**
 * auth.middleware.js
 *
 * Verifies the JWT Bearer token from the Authorization header.
 * On success: attaches req.user = { userId, email, iat, exp }
 * On failure: returns 401 immediately.
 *
 * SECURITY: This is the single source of truth for identity—never trust
 * userId sent from the frontend body/query params.
 */
const jwt = require("jsonwebtoken");

function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      message: "Missing or invalid authorization header",
    });
  }

  const token = authHeader.slice(7);

  if (!token) {
    return res.status(401).json({ success: false, message: "Token required" });
  }

  const JWT_SECRET = process.env.JWT_SECRET;
  if (!JWT_SECRET) {
    console.error("[auth] JWT_SECRET is not set — check your .env file");
    return res.status(500).json({ success: false, message: "Server configuration error" });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;

    // Debug log — confirms which user is making the request
    console.log("[auth] Authenticated user:", decoded.userId, "| route:", req.method, req.path);

    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: "Invalid or expired token" });
  }
}

module.exports = authMiddleware;
