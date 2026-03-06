// override: true ensures .env always wins over shell environment variables.
// Without this, a DATABASE_URL already set in the parent shell (e.g. pointing
// to a 'test' database) would silently override the .env value, causing P1000.
require("dotenv").config({ override: true });
// When NODE_ENV is unset (typical for npm run dev), treat as development so CORS allows tunnel origins
if (!process.env.NODE_ENV) process.env.NODE_ENV = "development";
const http = require("http");
const { Server } = require("socket.io");
const app = require("./app");
const { isAllowedOrigin } = require("./app");  // CORS check (includes *.trycloudflare.com)
const prisma = require("./config/prisma");

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin(origin, callback) {
      if (isAllowedOrigin(origin)) return callback(null, true);
      callback(new Error("CORS not allowed"));
    },
    methods: ["GET", "POST", "OPTIONS"],
    credentials: true,
  },
  // Allow both polling and websocket — client will use polling through CF tunnels
  transports: ["polling", "websocket"],
  allowEIO3: true,               // accept Engine.IO v3 clients (older browsers)
  pingTimeout: 60000,            // keep alive over slow CF tunnel connections
  pingInterval: 25000,
});

// ─────────────────────────────────────────────────────────
//  Meeting rooms & WebRTC signaling (multi-participant)
// ─────────────────────────────────────────────────────────
const RECONNECT_GRACE_MS = 5_000;

/** meetingId → Set<socketId> */
const roomMembers = new Map();
/** meetingId → timestamp of last departure */
const recentVacancies = new Map();
/** meetingId → Map<socketId, { userId, username }> */
const roomParticipants = new Map();

function normalizeMeetingId(value) {
  const id = typeof value === "string" ? value.trim() : "";
  if (!id || id.length > 50 || /[:/]/.test(id)) return null;
  return id;
}

function getEffectiveRoomSize(meetingId) {
  return roomMembers.get(meetingId)?.size ?? 0;
}

function recordVacancy(meetingId) {
  recentVacancies.set(meetingId, Date.now());
  setTimeout(() => recentVacancies.delete(meetingId), RECONNECT_GRACE_MS + 500);
}

function hasRecentVacancy(meetingId) {
  const ts = recentVacancies.get(meetingId);
  return ts != null && (Date.now() - ts) < RECONNECT_GRACE_MS;
}

/** All other socket IDs in the room (for mesh signaling). */
function getOtherPeersInRoom(meetingId, excludeSocketId) {
  const members = roomMembers.get(meetingId);
  if (!members) return [];
  return [...members].filter((id) => id !== excludeSocketId);
}

function getParticipantsInRoom(meetingId) {
  const map = roomParticipants.get(meetingId);
  if (!map) return [];
  return [...map.entries()].map(([socketId, data]) => ({
    socketId,
    userId: data.userId,
    username: data.username,
  }));
}

io.on("connection", (socket) => {
  socket.on("join-room", (payload) => {
    socket.meetingId = null;
    socket.userId = null;
    socket.username = null;

    const meetingId = normalizeMeetingId(payload?.meetingId ?? payload);
    const userId = payload?.userId != null ? String(payload.userId) : null;
    const username = payload?.username != null ? String(payload.username).trim() : null;

    if (!meetingId) {
      socket.emit("error", { message: "invalid meetingId" });
      return;
    }
    if (!userId || !username) {
      socket.emit("error", { message: "userId and username required" });
      return;
    }

    if (!roomMembers.has(meetingId)) roomMembers.set(meetingId, new Set());
    roomMembers.get(meetingId).add(socket.id);

    if (!roomParticipants.has(meetingId)) roomParticipants.set(meetingId, new Map());
    roomParticipants.get(meetingId).set(socket.id, { userId, username });

    socket.join(meetingId);
    socket.meetingId = meetingId;
    socket.roomId = meetingId;
    socket.userId = userId;
    socket.username = username;

    const newSize = getEffectiveRoomSize(meetingId);
    const otherSocketIds = getOtherPeersInRoom(meetingId, socket.id);
    console.log("[signaling] Room joined", { meetingId, socketId: socket.id, userId, username, clientCount: newSize });

    socket.to(meetingId).emit("user-joined", { userId, username, socketId: socket.id });

    if (newSize === 1) {
      // First person — nobody to connect to yet.
      socket.emit("role", { isOfferCreator: true });
    } else {
      // Uniform multi-peer path for ALL join counts (2, 3, 4 …):
      //   • Each existing peer creates one offer to the new joiner.
      //   • The new joiner answers each offer — no glare possible.
      //   • We also tell the new joiner the list of existing peers so it can
      //     trigger a fallback reoffer if any offer is lost in transit.
      socket.emit("role", { isOfferCreator: false });
      socket.emit("existing-participants", { socketIds: otherSocketIds });
      otherSocketIds.forEach((existingSocketId) => {
        io.to(existingSocketId).emit("start-offer-to", { targetSocketId: socket.id });
      });
    }
  });

  // ── request-reoffer ────────────────────────────────────────────────────────
  // New joiner asks an existing peer to re-send their offer when the original
  // was lost in transit (common with polling transport under load).
  // The server simply re-emits start-offer-to on that peer — no state change.
  socket.on("request-reoffer", ({ fromSocketId }) => {
    const meetingId = socket.meetingId ?? socket.roomId;
    if (!meetingId || !fromSocketId) return;
    const members = roomMembers.get(meetingId);
    if (!members || !members.has(fromSocketId)) return; // peer left already
    io.to(fromSocketId).emit("start-offer-to", { targetSocketId: socket.id });
    console.log("[signaling] reoffer requested", { requester: socket.id, from: fromSocketId });
  });

  socket.on("get-participants", () => {
    const meetingId = socket.meetingId ?? socket.roomId;
    if (!meetingId) {
      socket.emit("participants", []);
      return;
    }
    const list = getParticipantsInRoom(meetingId);
    socket.emit("participants", list);
  });

  socket.on("offer", ({ roomId, offer, targetSocketId }) => {
    const id = normalizeMeetingId(roomId ?? socket.meetingId);
    if (!id || !offer) return;
    const target = targetSocketId || (getOtherPeersInRoom(id, socket.id)[0] ?? null);
    if (target) io.to(target).emit("offer", { offer, fromSocketId: socket.id });
  });

  socket.on("answer", ({ roomId, answer, targetSocketId }) => {
    const id = normalizeMeetingId(roomId ?? socket.meetingId);
    if (!id || !answer) return;
    const target = targetSocketId || (getOtherPeersInRoom(id, socket.id)[0] ?? null);
    if (target) io.to(target).emit("answer", { answer, fromSocketId: socket.id });
  });

  socket.on("ice-candidate", ({ roomId, candidate, targetSocketId }) => {
    const id = normalizeMeetingId(roomId ?? socket.meetingId);
    if (!id || candidate == null) return;
    const target = targetSocketId || (getOtherPeersInRoom(id, socket.id)[0] ?? null);
    if (target) io.to(target).emit("ice-candidate", { candidate, fromSocketId: socket.id });
  });

  socket.on("mic-status", ({ roomId, muted }) => {
    const id = normalizeMeetingId(roomId ?? socket.meetingId);
    if (!id || typeof muted !== "boolean") return;
    socket.to(id).emit("peer-mic-status", { muted, fromSocketId: socket.id });
  });

  socket.on("camera-status", ({ roomId, cameraOff }) => {
    const id = normalizeMeetingId(roomId ?? socket.meetingId);
    if (!id || typeof cameraOff !== "boolean") return;
    socket.to(id).emit("peer-camera-status", { cameraOff, fromSocketId: socket.id });
  });

  socket.on("live-transcript", ({ roomId, speaker, text }) => {
    const id = normalizeMeetingId(roomId ?? socket.meetingId);
    if (!id || !text || !speaker) return;
    socket.to(id).emit("peer-transcript", { speaker, text });
  });

  socket.on("chat-message", ({ roomId, text }) => {
    const id = normalizeMeetingId(roomId ?? socket.meetingId);
    if (!id || typeof text !== "string" || !text.trim()) return;
    socket.to(id).emit("chat-message", {
      userId: socket.userId,
      username: socket.username,
      text: text.trim(),
      time: new Date().toISOString(),
    });
  });

  socket.on("disconnect", (reason) => {
    const meetingId = socket.meetingId ?? socket.roomId;
    const userId = socket.userId;
    const username = socket.username;

    if (meetingId) {
      const members = roomMembers.get(meetingId);
      if (members) {
        members.delete(socket.id);
        if (members.size === 0) {
          roomMembers.delete(meetingId);
          roomParticipants.delete(meetingId);
          recentVacancies.delete(meetingId);
        } else {
          recordVacancy(meetingId);
        }
      }

      const participants = roomParticipants.get(meetingId);
      if (participants) {
        participants.delete(socket.id);
        if (participants.size === 0) roomParticipants.delete(meetingId);
      }

      socket.to(meetingId).emit("user-left", { userId, username });
      socket.to(meetingId).emit("peer-left", { socketId: socket.id });
      socket.to(meetingId).emit("peer-disconnected");
    }

    socket.meetingId = null;
    socket.roomId = null;
    socket.userId = null;
    socket.username = null;
    console.log("[signaling] disconnect", { socketId: socket.id, reason });
  });
});

// ─────────────────────────────────────────────────────────
//  Startup: connect Prisma → then start HTTP server
// ─────────────────────────────────────────────────────────
async function startServer() {
  try {
    console.log("[db] Connecting to PostgreSQL via Prisma...");
    await prisma.$connect();
    console.log("[db] ✅ PostgreSQL connected successfully");

    server.listen(PORT, () => {
      console.log(`[server] ✅ Server running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("[db] ❌ Failed to connect to the database.");

    // Provide actionable error messages per failure type
    if (err.code === "P1001") {
      // Prisma: Can't reach database server
      console.error(
        "[db]    → ECONNREFUSED — PostgreSQL is not running or the host/port is wrong.\n" +
        `[db]      Check that PostgreSQL is running on port 5432.\n` +
        `[db]      DATABASE_URL used: ${process.env.DATABASE_URL ?? "(not set)"}`
      );
    } else if (err.code === "P1000") {
      // Prisma: Authentication failed
      console.error(
        "[db]    → Authentication failed — wrong username or password.\n" +
        "[db]      Verify the credentials in your DATABASE_URL."
      );
    } else if (err.code === "P1003") {
      // Prisma: Database does not exist
      console.error(
        "[db]    → Database not found — the specified database does not exist.\n" +
        "[db]      Create it with: createdb Video_Conferencing (or via pgAdmin)."
      );
    } else if (err.message?.toLowerCase().includes("econnrefused")) {
      console.error(
        "[db]    → ECONNREFUSED — Connection refused. Make sure PostgreSQL is running."
      );
    } else {
      console.error("[db]    →", err.message);
    }

    // Gracefully disconnect before exiting
    await prisma.$disconnect().catch(() => { });
    process.exit(1);
  }
}

// Handle unexpected errors and SIGTERM/SIGINT gracefully
process.on("unhandledRejection", async (reason) => {
  console.error("[server] Unhandled Rejection:", reason);
  await prisma.$disconnect().catch(() => { });
  process.exit(1);
});

process.on("SIGINT", async () => {
  console.log("\n[server] SIGINT received — shutting down gracefully...");
  await prisma.$disconnect();
  server.close(() => {
    console.log("[server] HTTP server closed.");
    process.exit(0);
  });
});

process.on("SIGTERM", async () => {
  console.log("[server] SIGTERM received — shutting down gracefully...");
  await prisma.$disconnect();
  server.close(() => {
    console.log("[server] HTTP server closed.");
    process.exit(0);
  });
});

startServer();
