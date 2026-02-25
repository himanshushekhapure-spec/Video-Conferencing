const meetingService = require("./meeting.service");

// SECURITY: Never trust userId from frontend. Always use session (req.user.userId from JWT).

async function create(req, res) {
  try {
    const userId = req.user.userId;
    if (!userId) {
      console.warn("[meeting.module] create rejected: no session user");
      return res.status(401).json({ success: false, message: "Not authenticated" });
    }
    const { title } = req.body || {};

    const meeting = await meetingService.createMeeting(userId, title);
    console.log("[meeting.module] create", { userId, meetingId: meeting?.id });

    return res.status(201).json({
      success: true,
      message: "Meeting created",
      meeting,
    });
  } catch (err) {
    console.error("Create meeting error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to create meeting",
    });
  }
}

async function list(req, res) {
  try {
    const userId = req.user.userId;
    if (!userId) {
      console.warn("[meeting.module] list rejected: no session user");
      return res.status(401).json({ success: false, message: "Not authenticated" });
    }

    const meetings = await meetingService.getMeetingsByHostId(userId);
    console.log("[meeting.module] list", { userId, count: meetings.length });

    return res.status(200).json({
      success: true,
      meetings,
    });
  } catch (err) {
    console.error("List meetings error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch meetings",
    });
  }
}

async function join(req, res) {
  try {
    const { meeting_code } = req.body || {};

    if (!meeting_code) {
      return res.status(400).json({
        success: false,
        message: "meeting_code is required",
      });
    }

    const meeting = await meetingService.getMeetingByCode(meeting_code);

    if (!meeting) {
      return res.status(404).json({
        success: false,
        message: "Meeting not found",
      });
    }

    return res.status(200).json({
      success: true,
      meeting,
    });
  } catch (err) {
    console.error("Join meeting error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to join meeting",
    });
  }
}

module.exports = {
  create,
  list,
  join,
};
