const {
    saveTranscript,
    getTranscriptsByUser,
    getTranscriptById,
    deleteTranscript,
} = require("./transcript.service");

// Simple in-memory rate limiter for the save endpoint.
// Limits anonymous (IP-based) callers to 10 saves per 10 minutes.
// Authenticated users get a more generous limit (30 per 10 min).
const _saveCounts = new Map(); // key → { count, resetAt }
const ANON_LIMIT = 10;
const AUTH_LIMIT = 30;
const WINDOW_MS = 10 * 60 * 1000; // 10 minutes

function checkRateLimit(key, limit) {
    const now = Date.now();
    const entry = _saveCounts.get(key);
    if (!entry || now > entry.resetAt) {
        _saveCounts.set(key, { count: 1, resetAt: now + WINDOW_MS });
        return true; // allowed
    }
    if (entry.count >= limit) return false; // blocked
    entry.count++;
    return true;
}

// Periodically clean up expired entries so the map doesn't grow unbounded
setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of _saveCounts) {
        if (now > entry.resetAt) _saveCounts.delete(key);
    }
}, WINDOW_MS);

/**
 * POST /api/transcripts
 * Save a transcript. Optional auth — guests without a token still get saved,
 * but with no userId. Auth users' transcripts are user-scoped.
 */
async function save(req, res) {
    try {
        const { meetingId, meetingName, transcript } = req.body;
        const userId = req.user?.userId ?? null;

        // Rate limiting: authenticated by userId, anonymous by IP
        const rateLimitKey = userId ?? (req.ip ?? "unknown");
        const limit = userId ? AUTH_LIMIT : ANON_LIMIT;
        if (!checkRateLimit(rateLimitKey, limit)) {
            return res.status(429).json({
                success: false,
                message: "Too many transcript saves. Please wait before trying again.",
            });
        }

        const record = await saveTranscript({ meetingId, meetingName, transcript, userId });
        return res.status(201).json({ success: true, transcript: record });
    } catch (err) {
        console.error("[transcript] save error:", err.message);
        return res.status(err.status ?? 500).json({ success: false, message: err.message });
    }
}

/**
 * GET /api/transcripts
 * Returns ONLY the authenticated user's transcripts.
 * Returns [] for unauthenticated callers (no data leakage).
 */
async function list(req, res) {
    try {
        const userId = req.user?.userId ?? null;
        const transcripts = await getTranscriptsByUser(userId);
        return res.json({ success: true, transcripts });
    } catch (err) {
        console.error("[transcript] list error:", err.message);
        return res.status(err.status ?? 500).json({ success: false, message: err.message });
    }
}

/**
 * GET /api/transcripts/:id
 * Fetch a single transcript — enforces ownership via userId.
 */
async function getById(req, res) {
    try {
        const { id } = req.params;
        const userId = req.user?.userId ?? null;
        const transcript = await getTranscriptById(id, userId);
        return res.json({ success: true, transcript });
    } catch (err) {
        console.error("[transcript] getById error:", err.message);
        return res.status(err.status ?? 500).json({ success: false, message: err.message });
    }
}

/**
 * DELETE /api/transcripts/:id
 * Delete a transcript — enforces ownership, requires auth.
 */
async function remove(req, res) {
    try {
        const { id } = req.params;
        const userId = req.user?.userId ?? null;
        await deleteTranscript(id, userId);
        return res.json({ success: true, message: "Transcript deleted" });
    } catch (err) {
        console.error("[transcript] delete error:", err.message);
        return res.status(err.status ?? 500).json({ success: false, message: err.message });
    }
}

module.exports = { save, list, getById, remove };
