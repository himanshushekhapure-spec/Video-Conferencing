// dotenv is loaded once in server.js (the app entry point)
const express = require("express");
const cors = require("cors");
const authRoutes = require("../routes/auth");
const createMeetingRoutes = require("../routes/meeting");
const meetingRoutes = require("./modules/meeting/meeting.routes");
const transcriptRoutes = require("./modules/transcript/transcript.routes");

// ── CORS origin whitelist ─────────────────────────────────────────────────────
//
// Set ALLOWED_ORIGINS in your .env as a comma-separated list of URLs, e.g.:
//   ALLOWED_ORIGINS=https://yourdomain.com,https://app.yourdomain.com
//
// In development (no env var) this falls back to localhost:3000.
// The wildcard "*" is NEVER used — this is intentional.
// ─────────────────────────────────────────────────────────────────────────────
const rawOrigins = process.env.ALLOWED_ORIGINS || "http://localhost:3000";
const allowedOrigins = rawOrigins
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

console.log("[cors] Allowed origins:", allowedOrigins);

// Allow Cloudflare Quick Tunnels and, in development, any origin so video-call signaling works when testing via tunnel
function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  try {
    const u = new URL(origin);
    if (u.hostname.endsWith(".trycloudflare.com")) return true;
    if (u.hostname.endsWith(".ngrok-free.app") || u.hostname.endsWith(".ngrok.io")) return true;
  } catch (_) { /* ignore */ }
  // In development, allow any origin so tunnel testing (Cloudflare, ngrok, etc.) never fails on CORS
  if (process.env.NODE_ENV !== "production") return true;
  return false;
}

const corsOptions = {
  origin(origin, callback) {
    if (isAllowedOrigin(origin)) return callback(null, true);
    console.warn(`[cors] Blocked request from disallowed origin: ${origin}`);
    callback(new Error(`CORS policy: origin '${origin}' is not allowed`));
  },
  credentials: true,        // needed for cookie-based auth
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

const app = express();

// CORS must be first — before express.json() and all routes.
// This also handles OPTIONS preflight requests explicitly.
app.use(cors(corsOptions));

app.use(express.json());

app.get("/", (req, res) => {
  res.send("Backend is working");
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", authRoutes);
app.use("/api/meetings", createMeetingRoutes);
app.use("/api/meetings", meetingRoutes);
app.use("/api/transcripts", transcriptRoutes);

// ── TURN credentials endpoint ─────────────────────────────────────────────────
// Returns Metered TURN servers from your dashboard credential (cognifymeet).
// Frontend fetches this before creating RTCPeerConnection so relay candidates work.
app.get("/api/turn-credentials", (req, res) => {
  const iceServers = [
    { urls: "stun:stun.relay.metered.ca:80" },
    {
      urls: "turn:global.relay.metered.ca:80",
      username: "ba68a95747de6c5751b40ed3",
      credential: "ykRLmnggXjCu8Czx",
    },
    {
      urls: "turn:global.relay.metered.ca:80?transport=tcp",
      username: "ba68a95747de6c5751b40ed3",
      credential: "ykRLmnggXjCu8Czx",
    },
    {
      urls: "turn:global.relay.metered.ca:443",
      username: "ba68a95747de6c5751b40ed3",
      credential: "ykRLmnggXjCu8Czx",
    },
    {
      urls: "turns:global.relay.metered.ca:443?transport=tcp",
      username: "ba68a95747de6c5751b40ed3",
      credential: "ykRLmnggXjCu8Czx",
    },
  ];
  console.log("[turn] Serving Metered TURN credentials (global.relay.metered.ca)");
  res.json(iceServers);
});

module.exports = app;
module.exports.allowedOrigins = allowedOrigins;
module.exports.isAllowedOrigin = isAllowedOrigin;

