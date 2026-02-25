const pool = require("../../config/db");
const generateMeetingCode = require("../../utils/generateMeetingCode");

async function createMeeting(hostId, title = null) {
  let meetingCode;
  let result;
  let attempts = 0;
  const maxAttempts = 10;

  do {
    meetingCode = generateMeetingCode();
    result = await pool.query(
      `INSERT INTO meetings (meeting_code, host_id, title)
       VALUES ($1, $2, $3)
       ON CONFLICT (meeting_code) DO NOTHING
       RETURNING id, meeting_code, host_id, title, created_at`,
      [meetingCode, hostId, title?.trim() || null]
    );
    attempts++;
    if (attempts >= maxAttempts) {
      throw new Error("Could not generate unique meeting code");
    }
  } while (result.rows.length === 0);

  return result.rows[0];
}

async function getMeetingsByHostId(hostId) {
  const result = await pool.query(
    `SELECT id, meeting_code, host_id, title, created_at
     FROM meetings
     WHERE host_id = $1
     ORDER BY created_at DESC`,
    [hostId]
  );
  return result.rows;
}

async function getMeetingByCode(meetingCode) {
  const result = await pool.query(
    `SELECT id, meeting_code, host_id, title, created_at
     FROM meetings
     WHERE meeting_code = $1`,
    [meetingCode?.trim() || ""]
  );
  return result.rows[0] || null;
}

module.exports = {
  createMeeting,
  getMeetingsByHostId,
  getMeetingByCode,
};
