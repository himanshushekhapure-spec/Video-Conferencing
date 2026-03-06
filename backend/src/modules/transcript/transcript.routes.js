const express = require("express");
const transcriptController = require("./transcript.controller");
const optionalAuth = require("../../middleware/optionalAuth.middleware");
const authMiddleware = require("../../middleware/auth.middleware");

const router = express.Router();

// Apply optional auth to ALL transcript routes.
// - Authenticated users → req.user is set → queries are user-scoped
// - Guests → req.user is undefined → save works, list returns []
router.use(optionalAuth);

// POST /api/transcripts        — save transcript (host or guest, rate-limited)
router.post("/", transcriptController.save);

// GET  /api/transcripts        — list caller's transcripts (empty for unauthenticated)
router.get("/", transcriptController.list);

// GET  /api/transcripts/:id    — fetch single transcript (ownership enforced)
router.get("/:id", transcriptController.getById);

// DELETE /api/transcripts/:id  — delete own transcript (requires auth)
// Uses authMiddleware (not optional) — unauthenticated deletes are always rejected.
router.delete("/:id", authMiddleware, transcriptController.remove);

module.exports = router;
