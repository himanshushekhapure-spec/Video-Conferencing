/**
 * transcript.service.js  — raw pg queries (bypasses Prisma for this table)
 *
 * Uses the shared pg Pool from src/config/db.js instead of its own Pool.
 * This avoids running two separate connection pools to the same database.
 *
 * All queries are scoped to userId so users can NEVER see each other's transcripts.
 */
const pool = require("../../config/db"); // shared pool — fixes the duplicate-pool bug

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Maximum accepted transcript body size — ~100,000 words */
const MAX_TRANSCRIPT_CHARS = 500_000;

/**
 * Save a meeting transcript.
 * @param {string}      meetingId    — the room id
 * @param {string}      meetingName  — human-readable name
 * @param {string}      transcript   — full text (Host: / Guest: prefixed lines)
 * @param {string|null} userId       — authenticated user's id from JWT (null for guests)
 */
async function saveTranscript({ meetingId, meetingName, transcript, userId = null }) {
    if (!meetingId || !meetingName || !transcript) {
        throw Object.assign(
            new Error("meetingId, meetingName and transcript are required"),
            { status: 400 }
        );
    }

    // #6 — hard limit to prevent DB flooding from huge payloads
    if (String(transcript).trim().length > MAX_TRANSCRIPT_CHARS) {
        throw Object.assign(
            new Error(`Transcript too large — maximum ${MAX_TRANSCRIPT_CHARS.toLocaleString()} characters`),
            { status: 413 }
        );
    }

    const result = await pool.query(
        `INSERT INTO meeting_transcripts (meeting_id, meeting_name, transcript, user_id)
         VALUES ($1, $2, $3, $4)
         RETURNING
             id,
             meeting_id   AS "meetingId",
             meeting_name AS "meetingName",
             transcript,
             user_id      AS "userId",
             created_at   AS "createdAt"`,
        [
            String(meetingId).trim(),
            String(meetingName).trim(),
            String(transcript).trim(),
            userId ? String(userId) : null,
        ]
    );
    return result.rows[0];
}

/**
 * Fetch all transcripts for a specific user.
 * Returns [] for unauthenticated callers (no data leakage).
 */
async function getTranscriptsByUser(userId) {
    if (!userId) return []; // unauthenticated → empty list, no leakage

    const result = await pool.query(
        `SELECT
             id,
             meeting_id   AS "meetingId",
             meeting_name AS "meetingName",
             transcript,
             created_at   AS "createdAt"
         FROM meeting_transcripts
         WHERE user_id = $1
         ORDER BY created_at DESC`,
        [String(userId)]
    );
    return result.rows;
}

/**
 * Fetch a single transcript by ID, enforcing ownership.
 * Returns 404 if the transcript doesn't exist or belongs to another user.
 */
async function getTranscriptById(id, userId) {
    if (!UUID_RE.test(String(id))) {
        throw Object.assign(new Error("Invalid transcript ID format"), { status: 400 });
    }
    if (!userId) {
        throw Object.assign(new Error("Authentication required"), { status: 401 });
    }

    const result = await pool.query(
        `SELECT
             id,
             meeting_id   AS "meetingId",
             meeting_name AS "meetingName",
             transcript,
             created_at   AS "createdAt"
         FROM meeting_transcripts
         WHERE id = $1 AND user_id = $2`,
        [String(id), String(userId)]
    );

    if (result.rows.length === 0) {
        throw Object.assign(new Error("Transcript not found"), { status: 404 });
    }
    return result.rows[0];
}

/**
 * Delete a transcript by ID, enforcing ownership.
 * #8 — previously missing, users had no way to remove their transcripts.
 */
async function deleteTranscript(id, userId) {
    if (!UUID_RE.test(String(id))) {
        throw Object.assign(new Error("Invalid transcript ID format"), { status: 400 });
    }
    if (!userId) {
        throw Object.assign(new Error("Authentication required to delete"), { status: 401 });
    }

    const result = await pool.query(
        `DELETE FROM meeting_transcripts
         WHERE id = $1 AND user_id = $2
         RETURNING id`,
        [String(id), String(userId)]
    );

    if (result.rows.length === 0) {
        throw Object.assign(new Error("Transcript not found or not authorized"), { status: 404 });
    }
}

// Keep the old name as an alias so existing callers don't break
const getAllTranscripts = () => getTranscriptsByUser(null);

module.exports = {
    saveTranscript,
    getAllTranscripts,        // legacy alias — returns [] (safe default)
    getTranscriptsByUser,    // use this going forward
    getTranscriptById,
    deleteTranscript,        // new
};
