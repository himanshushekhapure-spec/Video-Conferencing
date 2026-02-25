const crypto = require("crypto");
const pool = require("../src/config/db");

// SECURITY: Never trust userId from frontend. Always use session (req.user.userId from JWT).

async function createMeeting(req, res) {
  try {
    const userId = req.user.userId;
    if (!userId) {
      console.warn("[meeting] createMeeting rejected: no session user");
      return res.status(401).json({ success: false, message: "Not authenticated" });
    }
    const { title } = req.body || {};
    // Do NOT use any userId from body - only session

    const meeting_id = crypto.randomBytes(6).toString("hex");

    const result = await pool.query(
      `INSERT INTO meetings (meeting_code, host_id, title)
       VALUES ($1, $2, $3)
       RETURNING id, meeting_code AS meeting_id, host_id, title, created_at`,
      [meeting_id, userId, title?.trim() || null]
    );

    const meeting = result.rows[0];
    console.log("[meeting] createMeeting", { userId, meetingId: meeting?.id });

    return res.status(201).json({
      message: "Meeting created successfully",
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

async function getMyMeetings(req, res) {
  try {
    const userId = req.user.userId;
    if (!userId) {
      console.warn("[meeting] getMyMeetings rejected: no session user");
      return res.status(401).json({ success: false, message: "Not authenticated" });
    }

    const result = await pool.query(
      `SELECT * FROM meetings WHERE host_id = $1 ORDER BY created_at DESC`,
      [userId]
    );

    console.log("[meeting] getMyMeetings", { userId, count: result.rows.length });
    return res.json({ meetings: result.rows });
  } catch (err) {
    console.error("Get my meetings error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch meetings",
    });
  }
}

async function scheduleMeeting(req, res) {
  try {
    const userId = req.user.userId;
    if (!userId) {
      console.warn("[meeting] scheduleMeeting rejected: no session user");
      return res.status(401).json({ success: false, message: "Not authenticated" });
    }
    const { name, code, date, time } = req.body || {};
    // Do NOT use userId from body - only session

    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Meeting name is required",
      });
    }
    if (!code || typeof code !== "string" || !code.trim()) {
      return res.status(400).json({
        success: false,
        message: "Meeting code is required",
      });
    }
    if (!date || typeof date !== "string" || !date.trim()) {
      return res.status(400).json({
        success: false,
        message: "Date is required",
      });
    }
    if (!time || typeof time !== "string" || !time.trim()) {
      return res.status(400).json({
        success: false,
        message: "Time is required",
      });
    }

    const trimmedCode = code.replace(/\s/g, "").trim();
    const scheduledAt = new Date(`${date.trim()}T${time.trim()}`);

    if (isNaN(scheduledAt.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Invalid date or time format",
      });
    }

    const result = await pool.query(
      `INSERT INTO scheduled_meetings (name, code, scheduled_at, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, code, scheduled_at, created_by, created_at`,
      [name.trim(), trimmedCode, scheduledAt, userId]
    );

    const meeting = result.rows[0];

    return res.status(201).json({
      success: true,
      message: "Scheduled meeting created successfully",
      meeting,
    });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "A meeting with this code already exists",
      });
    }
    if (err.code === "23503") {
      return res.status(400).json({
        success: false,
        message: "Invalid createdBy: user not found",
      });
    }
    console.error("Schedule meeting error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to create scheduled meeting",
    });
  }
}

module.exports = {
  createMeeting,
  getMyMeetings,
  scheduleMeeting,
};
