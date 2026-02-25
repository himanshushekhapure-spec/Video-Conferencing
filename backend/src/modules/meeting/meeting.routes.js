const express = require("express");
const meetingController = require("./meeting.controller");
const authMiddleware = require("../../middleware/auth.middleware");

const router = express.Router();

router.use(authMiddleware);

router.post("/", meetingController.create);
router.get("/", meetingController.list);
router.post("/join", meetingController.join);

module.exports = router;
