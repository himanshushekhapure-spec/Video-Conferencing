const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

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

export async function register(name: string, email: string, password: string) {
  const url = `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"}/api/auth/register`;
  console.log("[API] POST", url);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email, password }),
  });
  return handleResponse<{ success: boolean; message: string }>(res);
}

export type AuthUser = { id: string; email?: string; full_name?: string };

export async function login(email: string, password: string) {
  const url = `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000"}/api/auth/login`;
  console.log("[API] POST", url);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return handleResponse<{ success: boolean; message: string; token: string; user: AuthUser }>(res);
}

export async function getCurrentUser(): Promise<AuthUser> {
  const token = getTokenFromCookie();
  if (!token) {
    clearAuthUserId();
    throw new Error("Not authenticated");
  }
  const url = `${API_URL}/api/auth/me`;
  const res = await fetch(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) clearAuthUserId();
  const data = await handleResponse<{ success: boolean; user: AuthUser }>(res);
  return data.user;
}

export function setAuthToken(token: string) {
  if (typeof window !== "undefined") {
    window.localStorage.setItem("auth_token", token);
  }
}

export function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem("auth_token");
}

function getTokenFromCookie(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/token=([^;]+)/);
  return match ? match[1].trim() : null;
}

const AUTH_USER_ID_KEY = "auth_user_id";

export function setAuthUserId(userId: string) {
  if (typeof window !== "undefined") window.localStorage.setItem(AUTH_USER_ID_KEY, userId);
}

export function getAuthUserId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(AUTH_USER_ID_KEY);
}

/** Clear user id so next user does not see previous user's localStorage data. Call on logout or 401. */
export function clearAuthUserId() {
  if (typeof window !== "undefined") window.localStorage.removeItem(AUTH_USER_ID_KEY);
}

export function getMeetingsStorageKeys(): { upcoming: string; past: string } | null {
  const userId = getAuthUserId();
  if (!userId) return null;
  return {
    upcoming: `upcomingMeetings_${userId}`,
    past: `pastMeetings_${userId}`,
  };
}

export type CreateMeetingResponse = {
  message: string;
  meeting: { meeting_id: string; id: string; host_id: string; title: string | null; created_at: string };
};

export async function createMeeting(title?: string): Promise<CreateMeetingResponse> {
  const token = getTokenFromCookie();
  if (!token) {
    throw new Error("Not authenticated");
  }
  const url = `${API_URL}/api/meetings/create`;
  console.log("[API] POST", url);
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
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
  const token = getTokenFromCookie();
  if (!token) {
    clearAuthUserId();
    throw new Error("Not authenticated");
  }
  const url = `${API_URL}/api/meetings/my`;
  console.log("[API] GET", url);
  const res = await fetch(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) clearAuthUserId();
  return handleResponse<GetMyMeetingsResponse>(res);
}

/** Resolve current user from server (session). Call before loading dashboard data so auth_user_id always matches token. */
export async function resolveSessionAndMeetings(): Promise<{
  user: AuthUser;
  meetings: MyMeeting[];
}> {
  const user = await getCurrentUser();
  if (user?.id) setAuthUserId(user.id);
  const data = await getMyMeetings();
  return { user, meetings: data.meetings ?? [] };
}
