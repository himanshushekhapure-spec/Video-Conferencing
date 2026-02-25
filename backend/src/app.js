require("dotenv").config();
const express = require("express");
const cors = require("cors");
const authRoutes = require("../routes/auth");
const createMeetingRoutes = require("../routes/meeting");
const meetingRoutes = require("./modules/meeting/meeting.routes");

const app = express();

app.use(express.json());
app.use(cors());

app.get("/", (req, res) => {
  res.send("Backend is working");
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", authRoutes);
app.use("/api/meetings", createMeetingRoutes);
app.use("/api/meetings", meetingRoutes);

module.exports = app;
