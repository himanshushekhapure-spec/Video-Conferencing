const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";  // empty = relative URL, routed through Next.js rewrite proxy

async function handleResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  console.log("[API] Response:", { status: res.status, ok: res.ok, data });
  if (!res.ok) {
    const message =
      (data as { message?: string }).message ||
      (res.status === 401 && "Invalid email or password") ||
      (res.status === 409 && "Email already registered") ||
      "Request failed";
    throw new Error(message);
  }
  return data as T;
}

/**
 * Unified token retrieval.
 * Checks localStorage first (set on login), then cookie fallback.
 * This ensures the correct user's token is always used.
 */
export function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  // Primary: localStorage (set explicitly on login)
  const lsToken = window.localStorage.getItem("auth_token");
  if (lsToken) return lsToken;
  // Fallback: cookie (set by some auth flows)
  if (typeof document !== "undefined") {
    const match = document.cookie.match(/(?:^|;\s*)token=([^;]+)/);
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

/** Store token in localStorage so it's reliably available. */
export function setAuthToken(token: string) {
  if (typeof window !== "undefined") {
    window.localStorage.setItem("auth_token", token);
  }
}

/** Remove token on logout. */
export function clearAuthToken() {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem("auth_token");
  }
}

/**
 * Expire the auth cookie that Next.js middleware uses to guard /dashboard.
 *
 * NOTE: this cookie is set client-side (document.cookie) so it cannot carry
 * the HttpOnly or Secure flags — that would require server-side Set-Cookie
 * headers. The cookie's sole purpose is SSR route protection; all actual API
 * auth uses the Authorization: Bearer header from localStorage. Never send
 * sensitive data in a client-set cookie.
 *
 * We call this everywhere user data is cleared so a stale cookie never lets
 * a logged-out user bypass the middleware redirect.
 */
export function clearAuthCookie() {
  if (typeof document === "undefined") return;
  // Overwrite with an already-expired date — browser deletes it immediately.
  document.cookie = "token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax";
}

const AUTH_USER_ID_KEY = "auth_user_id";

export function setAuthUserId(userId: string) {
  if (typeof window !== "undefined") window.localStorage.setItem(AUTH_USER_ID_KEY, userId);
}

export function getAuthUserId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(AUTH_USER_ID_KEY);
}

/**
 * Clear user id + auth token so the next user never sees this user's data.
 * Called on every 401 API response, programmatic redirects, and logout.
 * Also expires the middleware cookie so the route guard re-evaluates correctly.
 */
export function clearAuthUserId() {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(AUTH_USER_ID_KEY);
    clearAuthToken();
  }
  clearAuthCookie(); // ← was missing: 401 paths no longer leave stale cookies
}

/**
 * Wipe EVERYTHING from localStorage that belongs to a logged-in session,
 * and expire the middleware cookie.
 *
 * Called:
 *   - On login  → evicts the previous user's data before writing new credentials
 *   - On logout → via logout() below
 *   - On 401    → via clearAuthUserId() above
 *
 * This is the single definitive fix for cross-user data leaks.
 */
export function clearAllUserData() {
  if (typeof window === "undefined") return;
  // Nuke all auth + meeting + transcript keys.
  // Using clear() is safe here — all app state is server-sourced, nothing
  // important lives only in localStorage (meetings now come from the API).
  window.localStorage.clear();
  clearAuthCookie(); // ← was missing: login de-pollution no longer leaves previous user's cookie
}

/**
 * Full logout: clear all local state AND expire the auth cookie.
 * clearAllUserData() now handles the cookie too, so logout() is a thin wrapper.
 */
export function logout() {
  clearAllUserData(); // handles both localStorage AND the cookie
}

export function getMeetingsStorageKeys(): { upcoming: string; past: string } | null {
  const userId = getAuthUserId();
  if (!userId) return null;
  return {
    upcoming: `upcomingMeetings_${userId}`,
    past: `pastMeetings_${userId}`,
  };
}

// ── Auth helpers ──────────────────────────────────────────────────────────────

/** Returns { Authorization: "Bearer <token>" } or throws if not authed. */
function authHeaders(): Record<string, string> {
  const token = getAuthToken();
  if (!token) {
    clearAuthUserId();
    throw new Error("Not authenticated");
  }
  return { Authorization: `Bearer ${token}` };
}

// ── Auth API ──────────────────────────────────────────────────────────────────

export async function register(fullName: string, email: string, password: string) {
  const url = `${API_URL}/api/auth/register`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: fullName, email, password }), // backend expects "name", not "fullName"
  });
  return handleResponse<{ success: boolean; message: string }>(res);
}

export type AuthUser = { id: string; email?: string; full_name?: string };

export async function login(email: string, password: string) {
  const url = `${API_URL}/api/auth/login`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await handleResponse<{ success: boolean; message: string; token: string; user: AuthUser }>(res);
  // ── Evict ALL previous user data before storing new credentials ──────────────
  // This is the core fix: localStorage.clear() removes every key left by
  // the previous user (meetings, transcripts, role, details — everything)
  // before we write the new user's token and id.
  clearAllUserData();
  if (data.token) setAuthToken(data.token);
  return data;
}

export async function getCurrentUser(): Promise<AuthUser> {
  const res = await fetch(`${API_URL}/api/auth/me`, {
    method: "GET",
    headers: authHeaders(),
  });
  if (res.status === 401) clearAuthUserId();
  const data = await handleResponse<{ success: boolean; user: AuthUser }>(res);
  return data.user;
}

// ── Meeting API ───────────────────────────────────────────────────────────────

export type CreateMeetingResponse = {
  message: string;
  meeting: { meeting_id: string; id: string; host_id: string; title: string | null; created_at: string };
};

export async function createMeeting(title?: string): Promise<CreateMeetingResponse> {
  const res = await fetch(`${API_URL}/api/meetings/create`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(),
    },
    body: JSON.stringify(title != null ? { title } : {}),
  });
  return handleResponse<CreateMeetingResponse>(res);
}

export type MyMeeting = {
  id: string;
  host_id: string;
  meeting_code: string;
  title: string | null;
  created_at: string;
};

export type GetMyMeetingsResponse = { meetings: MyMeeting[] };

export async function getMyMeetings(): Promise<GetMyMeetingsResponse> {
  const res = await fetch(`${API_URL}/api/meetings/my`, {
    method: "GET",
    headers: authHeaders(),
  });
  if (res.status === 401) clearAuthUserId();
  return handleResponse<GetMyMeetingsResponse>(res);
}

// ── Scheduled Meetings API (server-backed, user-scoped) ───────────────────────

/**
 * A scheduled meeting stored in the DB against the authenticated user.
 * Using server storage eliminates cross-user localStorage leaks.
 */
export interface ScheduledMeeting {
  id: string;
  name: string;
  code: string;
  scheduledAt: string;  // ISO datetime string
  createdAt: string;
}

/**
 * Save a scheduled meeting to the server.
 * The backend scopes it to req.user.userId from the JWT — frontend userId is NEVER trusted.
 */
export async function scheduleMeeting(
  name: string,
  code: string,
  date: string,
  time: string
): Promise<{ success: boolean; meeting: ScheduledMeeting }> {
  const res = await fetch(`${API_URL}/api/meetings/schedule`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ name, code, date, time }),
  });
  return handleResponse<{ success: boolean; meeting: ScheduledMeeting }>(res);
}

/**
 * Fetch this user's scheduled meetings from the server.
 * The backend enforces WHERE created_by = userId — no user can see another's.
 */
export async function getScheduledMeetings(): Promise<ScheduledMeeting[]> {
  const res = await fetch(`${API_URL}/api/meetings/scheduled`, {
    method: "GET",
    headers: authHeaders(),
  });
  if (res.status === 401) clearAuthUserId();
  const data = await handleResponse<{ success: boolean; meetings: ScheduledMeeting[] }>(res);
  return data.meetings ?? [];
}

/**
 * Delete a scheduled meeting. The backend checks created_by = userId before deleting.
 */
export async function deleteScheduledMeeting(id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/meetings/scheduled/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  await handleResponse<{ success: boolean }>(res);
}

/** Resolve current user from server (session). Call before loading dashboard data so auth_user_id always matches token. */
export async function resolveSessionAndMeetings(): Promise<{
  user: AuthUser;
  userId: string;
  meetings: MyMeeting[];
  scheduledMeetings: ScheduledMeeting[];
}> {
  const user = await getCurrentUser();
  const userId = user?.id ?? "";
  if (userId) setAuthUserId(userId);
  const [meetingsData, scheduledMeetings] = await Promise.all([
    getMyMeetings(),
    getScheduledMeetings(),
  ]);
  return {
    user,
    userId,
    meetings: meetingsData.meetings ?? [],
    scheduledMeetings,
  };
}

/**
 * Record a meeting that the current user attended as a guest.
 * Stored under guestAttended_<userId> so it is strictly user-scoped.
 * clearAllUserData() (called on login/logout) wipes this automatically.
 *
 * @param userId   The authenticated user's id (from resolveSessionAndMeetings)
 * @param meeting  The meeting details to record
 */
export function writeGuestAttended(
  userId: string,
  meeting: { id: string; name: string; code: string; date: string; time: string }
): void {
  if (typeof window === "undefined" || !userId) return;
  const key = `guestAttended_${userId}`;
  try {
    const raw = localStorage.getItem(key);
    const existing: { id: string; name: string; code: string; date: string; time: string }[] = raw ? JSON.parse(raw) : [];
    // Deduplicate by code
    const updated = [meeting, ...existing.filter((m) => m.code !== meeting.code)];
    localStorage.setItem(key, JSON.stringify(updated));
  } catch { /* ignore */ }
}

// ── Transcript API ────────────────────────────────────────────────────────────

export interface TranscriptRecord {
  id: string;
  meetingId: string;
  meetingName: string;
  transcript: string;
  createdAt: string;
}

/**
 * Save the full transcript once a meeting ends.
 * Sends auth token so transcripts are tied to the authenticated user's session.
 */
export async function saveTranscript(
  meetingId: string,
  meetingName: string,
  transcript: string
): Promise<{ success: boolean; transcript: TranscriptRecord }> {
  const token = getAuthToken(); // optional auth — guests may not have a token
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}/api/transcripts`, {
    method: "POST",
    headers,
    body: JSON.stringify({ meetingId, meetingName, transcript }),
  });
  return handleResponse<{ success: boolean; transcript: TranscriptRecord }>(res);
}

/**
 * Fetch saved transcripts.  Auth token is sent so only the
 * current user's transcripts are returned from the server.
 */
export async function getTranscripts(): Promise<TranscriptRecord[]> {
  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}/api/transcripts`, { headers });
  const data = await handleResponse<{ success: boolean; transcripts: TranscriptRecord[] }>(res);
  return data.transcripts ?? [];
}

/**
 * Fetch a single transcript by its DB id.
 */
export async function getTranscriptById(id: string): Promise<TranscriptRecord> {
  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}/api/transcripts/${encodeURIComponent(id)}`, { headers });
  const data = await handleResponse<{ success: boolean; transcript: TranscriptRecord }>(res);
  return data.transcript;
}

/**
 * Delete a transcript by id. Requires auth.
 */
export async function deleteTranscript(id: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/transcripts/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  await handleResponse<{ success: boolean }>(res);
}
