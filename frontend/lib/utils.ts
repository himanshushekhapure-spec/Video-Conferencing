import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// ─── Meeting ID: ensure only clean codes like "abc-123-xyz" are used in routes ───

/** Valid meeting id: only lowercase letters, numbers, hyphens; 3–30 chars; no colons/slashes (rejects URLs). */
const MEETING_ID_REGEX = /^[a-z0-9][a-z0-9-]{2,29}$/;

export function isValidMeetingId(id: string): boolean {
  if (!id || typeof id !== "string") return false;
  const trimmed = id.trim();
  return MEETING_ID_REGEX.test(trimmed) && !trimmed.includes(":") && !trimmed.includes("/");
}

/**
 * Parse user input (meeting code or full URL) into a valid meeting id for routing.
 * - If input looks like a URL, extracts the meeting id from the path (e.g. /meeting/abc-123).
 * - Otherwise normalizes and validates the code (lowercase, trim, no spaces).
 * Returns null if no valid meeting id can be derived.
 */
export function parseMeetingIdFromInput(input: string): string | null {
  const raw = input.replace(/\s/g, "").trim();
  if (!raw) return null;

  // Full URL or paste that looks like URL → extract id only from /meeting/... path
  if (raw.includes("://") || raw.includes("localhost") || /^https?:\//i.test(raw)) {
    try {
      const url = raw.startsWith("http") ? new URL(raw) : new URL(`https://${raw.replace(/^\/+/, "")}`);
      const path = url.pathname || "";
      const match = path.match(/\/meeting\/([^/?#]+)/);
      if (!match) return null; // no /meeting/ in path → don't use other segments (e.g. "dashboard")
      const segment = match[1];
      const decoded = decodeURIComponent(segment);
      const normalized = decoded.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
      return normalized.length >= 3 && isValidMeetingId(normalized) ? normalized : null;
    } catch {
      return null;
    }
  }

  // Plain code: normalize and validate
  const normalized = raw.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return isValidMeetingId(normalized) ? normalized : null;
}

/** Sanitize meeting code for create flow: ensure format xxx-xxx-xxx (alphanumeric only, no leading/trailing hyphens). */
export function sanitizeMeetingCode(code: string): string {
  const cleaned = code.replace(/\s/g, "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!cleaned) return "";
  const padded = cleaned.length < 9 ? cleaned.padEnd(9, "0") : cleaned.slice(0, 9);
  return `${padded.slice(0, 3)}-${padded.slice(3, 6)}-${padded.slice(6, 9)}`;
}
