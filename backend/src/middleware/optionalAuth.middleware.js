/**
 * optionalAuth.middleware.js
 *
 * Like authMiddleware but does NOT reject unauthenticated requests.
 * If a valid Bearer token is present → sets req.user.
 * If absent or invalid → leaves req.user undefined and calls next().
 *
 * Use on routes that should work for both authed and guest callers,
 * but need to know WHO is calling when a token IS present.
 */
const jwt = require("jsonwebtoken");

function optionalAuth(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return next(); // no token — that's fine
    }

    const token = authHeader.slice(7);
    const JWT_SECRET = process.env.JWT_SECRET;
    if (!JWT_SECRET || !token) return next();

    try {
        req.user = jwt.verify(token, JWT_SECRET);
    } catch {
        // Invalid / expired token — treat as unauthenticated, not as an error
        req.user = undefined;
    }
    next();
}

module.exports = optionalAuth;
