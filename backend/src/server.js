require("dotenv").config();
const http = require("http");
const { Server } = require("socket.io");
const app = require("./app");
require("./config/db");

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: "*" },
});

const MAX_PEERS_PER_ROOM = 2;

function normalizeRoomId(roomId) {
  const id = typeof roomId === "string" ? roomId.trim() : "";
  if (!id || id.length > 50 || id.includes(":") || id.includes("/")) return null;
  return id;
}

function getOtherPeerInRoom(io, roomId, excludeSocketId) {
  const room = io.sockets.adapter.rooms.get(roomId);
  if (!room || room.size !== MAX_PEERS_PER_ROOM) return null;
  const ids = Array.from(room);
  const other = ids.find((id) => id !== excludeSocketId);
  return other || null;
}

io.on("connection", (socket) => {
  socket.on("join-room", (roomId) => {
    socket.roomId = null;
    const id = normalizeRoomId(roomId);
    if (!id) {
      socket.emit("error", { message: "invalid roomId" });
      return;
    }

    const room = io.sockets.adapter.rooms.get(id);
    const currentSize = room ? room.size : 0;

    if (currentSize >= MAX_PEERS_PER_ROOM) {
      socket.emit("room-full", { roomId: id });
      return;
    }

    socket.join(id);
    socket.roomId = id;
    const roomAfter = io.sockets.adapter.rooms.get(id);
    const clients = roomAfter ? Array.from(roomAfter) : [];

    console.log("[signaling] Room joined", { roomId: id, socketId: socket.id, clientCount: clients.length });

    if (clients.length === 1) {
      socket.emit("role", { isOfferCreator: true });
      console.log("[signaling] role assigned: offer creator", { socketId: socket.id });
    }

    if (clients.length === MAX_PEERS_PER_ROOM) {
      socket.emit("role", { isOfferCreator: false });
      console.log("[signaling] role assigned: answerer", { socketId: socket.id });
      io.to(clients[0]).emit("start-offer");
      console.log("[signaling] start-offer sent to offer creator only", { roomId: id, targetSocketId: clients[0] });
    }
  });

  socket.on("offer", ({ roomId, offer }) => {
    const id = normalizeRoomId(roomId);
    if (!id || !offer) return;
    const other = getOtherPeerInRoom(io, id, socket.id);
    if (other) {
      io.to(other).emit("offer", { offer });
    }
  });

  socket.on("answer", ({ roomId, answer }) => {
    const id = normalizeRoomId(roomId);
    if (!id || !answer) return;
    const other = getOtherPeerInRoom(io, id, socket.id);
    if (other) {
      io.to(other).emit("answer", { answer });
    }
  });

  socket.on("ice-candidate", ({ roomId, candidate }) => {
    const id = normalizeRoomId(roomId);
    if (!id || candidate == null) return;
    const other = getOtherPeerInRoom(io, id, socket.id);
    if (other) {
      io.to(other).emit("ice-candidate", { candidate });
    }
  });

  socket.on("disconnect", (reason) => {
    const roomId = socket.roomId;
    if (roomId) {
      socket.leave(roomId);
      socket.to(roomId).emit("peer-disconnected");
    }
    socket.roomId = null;
    console.log("[signaling] disconnect", { socketId: socket.id, reason });
  });
});

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
