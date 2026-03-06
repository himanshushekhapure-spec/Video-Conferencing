const crypto = require("crypto");
const pool = require("../src/config/db");

// SECURITY: Never trust userId from frontend — always use req.user.userId from JWT.

async function createMeeting(req, res) {
  try {
    const userId = req.user.userId;
    const { title } = req.body || {};

    const meeting_id = crypto.randomBytes(6).toString("hex");
    const result = await pool.query(
      `INSERT INTO meetings (meeting_code, host_id, title)
       VALUES ($1, $2, $3)
       RETURNING id, meeting_code AS meeting_id, host_id, title, created_at`,
      [meeting_id, userId, title?.trim() || null]
    );

    const meeting = result.rows[0];
    console.log("[meeting] createMeeting", { userId, meetingId: meeting?.id });
    return res.status(201).json({ message: "Meeting created successfully", meeting });
  } catch (err) {
    console.error("Create meeting error:", err);
    return res.status(500).json({ success: false, message: "Failed to create meeting" });
  }
}

async function getMyMeetings(req, res) {
  try {
    const userId = req.user.userId;
    console.log("[meeting] getMyMeetings — authenticated user:", userId);

    const result = await pool.query(
      `SELECT id, meeting_code AS "meetingCode", host_id AS "hostId", title, created_at AS "createdAt"
       FROM meetings
       WHERE host_id = $1
       ORDER BY created_at DESC`,
      [userId]
    );

    console.log("[meeting] getMyMeetings", { userId, count: result.rows.length });
    return res.json({ meetings: result.rows });
  } catch (err) {
    console.error("Get my meetings error:", err);
    return res.status(500).json({ success: false, message: "Failed to fetch meetings" });
  }
}

async function scheduleMeeting(req, res) {
  try {
    const userId = req.user.userId;
    console.log("[meeting] scheduleMeeting — authenticated user:", userId);

    const { name, code, date, time } = req.body || {};

    if (!name?.trim()) return res.status(400).json({ success: false, message: "Meeting name is required" });
    if (!code?.trim()) return res.status(400).json({ success: false, message: "Meeting code is required" });
    if (!date?.trim()) return res.status(400).json({ success: false, message: "Date is required" });
    if (!time?.trim()) return res.status(400).json({ success: false, message: "Time is required" });

    const trimmedCode = code.replace(/\s/g, "").trim();
    const scheduledAt = new Date(`${date.trim()}T${time.trim()}`);
    if (isNaN(scheduledAt.getTime())) {
      return res.status(400).json({ success: false, message: "Invalid date or time format" });
    }

    // Server-side future-date guard (2-minute tolerance for client/server clock skew)
    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
    if (scheduledAt < twoMinutesAgo) {
      return res.status(400).json({
        success: false,
        message: "Scheduled time must be in the future",
      });
    }

    const result = await pool.query(
      `INSERT INTO scheduled_meetings (name, code, scheduled_at, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, code, scheduled_at AS "scheduledAt", created_by AS "createdBy", created_at AS "createdAt"`,
      [name.trim(), trimmedCode, scheduledAt, userId]
    );

    const meeting = result.rows[0];
    console.log("[meeting] scheduleMeeting created", { userId, meetingId: meeting?.id });
    return res.status(201).json({ success: true, message: "Scheduled meeting created successfully", meeting });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ success: false, message: "A meeting with this code already exists" });
    }
    console.error("Schedule meeting error:", err);
    return res.status(500).json({ success: false, message: "Failed to create scheduled meeting" });
  }
}

async function getScheduledMeetings(req, res) {
  try {
    const userId = req.user.userId;
    console.log("[meeting] getScheduledMeetings — authenticated user:", userId);

    const result = await pool.query(
      `SELECT id, name, code, scheduled_at AS "scheduledAt", created_at AS "createdAt"
       FROM scheduled_meetings
       WHERE created_by = $1
       ORDER BY scheduled_at ASC`,
      [userId]
    );

    console.log("[meeting] getScheduledMeetings", { userId, count: result.rows.length });
    return res.json({ success: true, meetings: result.rows });
  } catch (err) {
    console.error("Get scheduled meetings error:", err);
    return res.status(500).json({ success: false, message: "Failed to fetch scheduled meetings" });
  }
}

async function deleteScheduledMeeting(req, res) {
  try {
    const userId = req.user.userId;
    const { id } = req.params;
    console.log("[meeting] deleteScheduledMeeting — authenticated user:", userId, "meetingId:", id);

    // Ownership check — user can only delete their own meetings
    const result = await pool.query(
      `DELETE FROM scheduled_meetings
       WHERE id = $1 AND created_by = $2
       RETURNING id`,
      [id, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Meeting not found or not authorized" });
    }

    return res.json({ success: true, message: "Meeting deleted" });
  } catch (err) {
    console.error("Delete scheduled meeting error:", err);
    return res.status(500).json({ success: false, message: "Failed to delete meeting" });
  }
}

module.exports = {
  createMeeting,
  getMyMeetings,
  scheduleMeeting,
  getScheduledMeetings,
  deleteScheduledMeeting,
};
