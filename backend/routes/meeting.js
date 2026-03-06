const express = require("express");
const meetingController = require("../controllers/meetingController");
const authMiddleware = require("../src/middleware/auth.middleware");

const router = express.Router();

// All routes require authentication — authMiddleware verifies JWT and sets req.user
router.use(authMiddleware);

// Instant meeting
router.post("/create", meetingController.createMeeting);

// Schedule a meeting (saves to DB against userId — not localStorage)
router.post("/schedule", meetingController.scheduleMeeting);

// My instant meetings (host_id = userId)
router.get("/my", meetingController.getMyMeetings);

// Scheduled meetings — filtered strictly by created_by = userId
router.get("/scheduled", meetingController.getScheduledMeetings);

// Delete a scheduled meeting (ownership enforced server-side)
router.delete("/scheduled/:id", meetingController.deleteScheduledMeeting);

module.exports = router;
