const express = require("express");
const meetingController = require("../controllers/meetingController");
const authMiddleware = require("../src/middleware/auth.middleware");

const router = express.Router();

router.post("/create", authMiddleware, meetingController.createMeeting);
router.post("/", authMiddleware, meetingController.scheduleMeeting);
router.get("/my", authMiddleware, meetingController.getMyMeetings);

module.exports = router;
