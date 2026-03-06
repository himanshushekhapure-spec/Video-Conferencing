"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MeetingCard } from "@/components/meeting/meeting-card";
import { SavedTranscriptModal, type SavedTranscript } from "@/components/meeting/transcript-modal";
import { TranscriptBrowserModal } from "@/components/meeting/transcript-browser";
import {
  resolveSessionAndMeetings,
  clearAuthUserId,
  getTranscripts,
  scheduleMeeting,
  deleteScheduledMeeting,
  type MyMeeting,
  type TranscriptRecord,
  type ScheduledMeeting,
} from "@/lib/api";
import { cn, parseMeetingIdFromInput, sanitizeMeetingCode, isValidMeetingId } from "@/lib/utils";
import {
  Calendar,
  Camera,
  FileText,
  Mic,
  PhoneOff,
  Plus,
  Video,
  Zap,
  Trash2,
} from "lucide-react";

function formatMeetingDate(iso: string) {
  try {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  } catch {
    return iso;
  }
}

function formatMeetingDateTime(dateOrIso: string, time?: string) {
  try {
    const isoStr = time ? `${dateOrIso}T${time}` : dateOrIso;
    const d = new Date(isoStr);
    return isNaN(d.getTime()) ? dateOrIso : d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return dateOrIso;
  }
}

/** Generates a random meeting code in format xxx-xxx-xxx (letters and numbers). */
function generateMeetingCode(): string {
  const raw = Math.random().toString(36).substring(2, 11);
  const chars = raw.padEnd(9, "0").toLowerCase().replace(/[^a-z0-9]/g, "0");
  return `${chars.slice(0, 3)}-${chars.slice(3, 6)}-${chars.slice(6, 9)}`;
}

export default function DashboardPage() {
  const router = useRouter();
  const [meetingCode, setMeetingCode] = useState("");
  const [joinError, setJoinError] = useState("");
  const [meetings, setMeetings] = useState<MyMeeting[]>([]);

  // ── Scheduled meetings now come from the SERVER (not localStorage) ──────────
  // This is the core fix: server enforces WHERE created_by = userId,
  // so User A can never see User B's scheduled meetings.
  const [scheduledMeetings, setScheduledMeetings] = useState<ScheduledMeeting[]>([]);
  const [pastMeetings, setPastMeetings] = useState<{ id: string; name: string; code: string; date: string; time: string }[]>([]);

  const [newMeetingModalOpen, setNewMeetingModalOpen] = useState(false);
  const [meetingName, setMeetingName] = useState("");
  const [newMeetingCode, setNewMeetingCode] = useState("");
  const [meetingDate, setMeetingDate] = useState("");
  const [meetingTime, setMeetingTime] = useState("");
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [createMeetingErrors, setCreateMeetingErrors] = useState<{ name?: string; date?: string; time?: string; code?: string }>({});

  // Transcript state
  const [transcripts, setTranscripts] = useState<TranscriptRecord[]>([]);
  const [viewingTranscript, setViewingTranscript] = useState<SavedTranscript | null>(null);
  const [transcriptBrowserOpen, setTranscriptBrowserOpen] = useState(false);

  /** ISO date string for today in the local timezone (e.g. "2026-03-02").
   * Used as the `min` attribute on the date picker so past days are greyed
   * out and unselectable at the browser level. */
  const todayStr = useMemo(() => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }, []);

  /** true while the initial session + meetings fetch is in-flight */
  const [dataLoading, setDataLoading] = useState(true);

  const pathname = usePathname();

  // ── Resolve session + fetch all data from server ─────────────────────────────
  // resolveSessionAndMeetings() calls /api/auth/me first, then /api/meetings/my
  // and /api/meetings/scheduled in parallel — all require a valid JWT, all return
  // only the authenticated user's data.
  useEffect(() => {
    if (typeof window === "undefined" || pathname !== "/dashboard") return;

    resolveSessionAndMeetings()
      .then(({ meetings: apiMeetings, scheduledMeetings: serverScheduled, userId }) => {
        setMeetings(apiMeetings);

        // Split server-scheduled meetings into upcoming / past by scheduledAt
        const now = new Date();
        const upcoming = serverScheduled.filter(m => new Date(m.scheduledAt) > now);
        const serverPast = serverScheduled
          .filter(m => new Date(m.scheduledAt) <= now)
          .map(m => ({
            id: m.id,
            name: m.name,
            code: m.code,
            date: new Date(m.scheduledAt).toISOString().substring(0, 10),
            time: new Date(m.scheduledAt).toISOString().substring(11, 16),
          }));

        setScheduledMeetings(upcoming);

        // ── Guest-attended meetings (user-scoped localStorage) ──────────────────
        // These are meetings the user joined as a guest — they are NOT in
        // scheduled_meetings on the server. We store them under a key that
        // includes the userId so different accounts NEVER share data.
        // clearAllUserData() (called on login/logout) wipes this key too.
        let guestAttended: typeof serverPast = [];
        try {
          const raw = localStorage.getItem(`guestAttended_${userId}`);
          if (raw) guestAttended = JSON.parse(raw);
        } catch { /* ignore */ }

        // Merge: server past first, then guest-attended — deduplicated by code
        const allPast = [...serverPast, ...guestAttended].filter(
          (m, i, arr) => arr.findIndex(x => x.code === m.code) === i
        );
        setPastMeetings(allPast);
      })
      .catch((err) => {
        console.log("[Dashboard] Session/meetings error:", err);
        clearAuthUserId();
        router.push("/sign-in");
      })
      .finally(() => setDataLoading(false)); // Set dataLoading to false here

    // Fetch saved transcripts (user-scoped — auth token sent by getTranscripts())
    getTranscripts()
      .then((t) => setTranscripts(t))
      .catch(() => { /* ignore */ });
  }, [pathname, router]);

  function handleJoin() {
    const parsed = parseMeetingIdFromInput(meetingCode);
    if (!parsed) {
      setJoinError("Please enter a valid meeting code or meeting link");
      return;
    }
    setJoinError("");
    if (typeof window !== "undefined") {
      localStorage.setItem("meetingRole", "guest");
    }
    router.push(`/meeting/${parsed}`);
  }

  function openNewMeetingModal() {
    setNewMeetingCode(generateMeetingCode());
    setMeetingName("");
    setMeetingDate("");
    setMeetingTime("");
    setCreateMeetingErrors({});
    setNewMeetingModalOpen(true);
  }

  function closeNewMeetingModal() {
    setNewMeetingModalOpen(false);
    setCreateMeetingErrors({});
  }

  async function handleCreateMeeting() {
    const name = meetingName.trim();
    const date = meetingDate.trim();
    const time = meetingTime.trim();
    const code = sanitizeMeetingCode(newMeetingCode) || sanitizeMeetingCode(generateMeetingCode());

    const errors: { name?: string; date?: string; time?: string; code?: string } = {};
    if (!name) errors.name = "Meeting name is required";
    if (!date) errors.date = "Please select a date";
    if (!time) errors.time = "Please select a time";
    if (!isValidMeetingId(code)) errors.code = "Invalid meeting code format";

    // Past-date guard: the scheduled date+time must be at least 1 minute in the future
    if (date && time) {
      const scheduledAt = new Date(`${date}T${time}`);
      const oneMinuteFromNow = new Date(Date.now() + 60_000);
      if (scheduledAt < oneMinuteFromNow) {
        errors.date = "Scheduled time must be at least 1 minute in the future";
      }
    }

    if (Object.keys(errors).length > 0) {
      setCreateMeetingErrors(errors);
      return;
    }

    setScheduleLoading(true);
    setCreateMeetingErrors({});

    try {
      // Save to the SERVER — creates a row in scheduled_meetings with created_by = JWT userId
      const { meeting: saved } = await scheduleMeeting(name, code, date, time);

      const scheduledAt = new Date(`${date}T${time}`);
      const now = new Date();

      if (scheduledAt > now) {
        setScheduledMeetings((prev) => [saved, ...prev]);
      } else {
        setPastMeetings((prev) => [{
          id: saved.id, name: saved.name, code: saved.code,
          date, time,
        }, ...prev]);
      }

      // Also store in localStorage for quick access inside the meeting room
      if (typeof window !== "undefined") {
        localStorage.setItem("meetingRole", "host");
        localStorage.setItem("meetingDetails", JSON.stringify({ name, code, date, time }));
      }

      closeNewMeetingModal();
      router.push(`/meeting/${code}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create meeting";
      setCreateMeetingErrors({ code: msg });
    } finally {
      setScheduleLoading(false);
    }
  }

  async function handleDeleteScheduled(id: string) {
    try {
      await deleteScheduledMeeting(id);
      setScheduledMeetings((prev) => prev.filter((m) => m.id !== id));
    } catch {
      // silent
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* New Meeting Modal */}
      {newMeetingModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: "rgba(0,0,0,0.5)" }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-meeting-title"
          onClick={closeNewMeetingModal}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl",
              "focus-within:outline-none"
            )}
          >
            <h2 id="new-meeting-title" className="text-xl font-semibold text-card-foreground">
              New meeting
            </h2>
            <div className="mt-6 space-y-4">
              <div>
                <label htmlFor="meeting-name" className="mb-1.5 block text-sm font-medium text-muted-foreground">
                  Meeting name
                </label>
                <Input
                  id="meeting-name"
                  type="text"
                  placeholder="e.g. Team standup"
                  value={meetingName}
                  onChange={(e) => {
                    setMeetingName(e.target.value);
                    if (createMeetingErrors.name) setCreateMeetingErrors((prev) => ({ ...prev, name: undefined }));
                  }}
                  className="rounded-xl"
                  error={!!createMeetingErrors.name}
                />
                {createMeetingErrors.name && <p className="mt-1 text-sm text-destructive">{createMeetingErrors.name}</p>}
              </div>
              <div>
                <label htmlFor="meeting-code" className="mb-1.5 block text-sm font-medium text-muted-foreground">
                  Meeting code
                </label>
                <Input
                  id="meeting-code"
                  type="text"
                  placeholder="xxx-xxx-xxx"
                  value={newMeetingCode}
                  onChange={(e) => setNewMeetingCode(e.target.value)}
                  className="rounded-xl font-mono"
                  error={!!createMeetingErrors.code}
                />
                {createMeetingErrors.code
                  ? <p className="mt-1 text-sm text-destructive">{createMeetingErrors.code}</p>
                  : <p className="mt-1 text-xs text-muted-foreground">Auto-generated; you can edit if needed.</p>
                }
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="meeting-date" className="mb-1.5 block text-sm font-medium text-muted-foreground">Date</label>
                  <Input
                    id="meeting-date"
                    type="date"
                    value={meetingDate}
                    min={todayStr}
                    onChange={(e) => {
                      setMeetingDate(e.target.value);
                      // Clear both date and time errors when date changes —
                      // the combined past-date check may now pass.
                      if (createMeetingErrors.date || createMeetingErrors.time) {
                        setCreateMeetingErrors((prev) => ({ ...prev, date: undefined, time: undefined }));
                      }
                    }}
                    className="rounded-xl"
                    error={!!createMeetingErrors.date}
                  />
                  {createMeetingErrors.date && <p className="mt-1 text-sm text-destructive">{createMeetingErrors.date}</p>}
                </div>
                <div>
                  <label htmlFor="meeting-time" className="mb-1.5 block text-sm font-medium text-muted-foreground">Time</label>
                  <Input
                    id="meeting-time"
                    type="time"
                    value={meetingTime}
                    onChange={(e) => {
                      setMeetingTime(e.target.value);
                      if (createMeetingErrors.time) setCreateMeetingErrors((prev) => ({ ...prev, time: undefined }));
                    }}
                    className="rounded-xl"
                    error={!!createMeetingErrors.time}
                  />
                  {createMeetingErrors.time && <p className="mt-1 text-sm text-destructive">{createMeetingErrors.time}</p>}
                </div>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <Button variant="secondary" onClick={closeNewMeetingModal}>Cancel</Button>
              <Button onClick={handleCreateMeeting} disabled={scheduleLoading}>
                {scheduleLoading ? "Saving…" : "Create meeting"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Hero Section */}
      <section className="grid gap-8 lg:grid-cols-2 lg:gap-12">
        <div className="flex flex-col justify-center">
          <h1 className="text-3xl font-bold tracking-tight text-card-foreground sm:text-4xl lg:text-5xl">
            Premium video meetings. Now free for everyone.
          </h1>
          <p className="mt-4 max-w-xl text-lg text-muted-foreground">
            We re-engineered the service we built for secure business meetings,
            Cognify Meet, to make it free and available for all.
          </p>
          <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
            <Button onClick={openNewMeetingModal}>
              <Plus className="size-5" />
              New meeting
            </Button>
            <div className="flex flex-col gap-1">
              <div className="flex gap-2">
                <Input
                  type="text"
                  placeholder="Enter a code or link"
                  className="flex-1"
                  value={meetingCode}
                  onChange={(e) => {
                    setMeetingCode(e.target.value);
                    if (joinError) setJoinError("");
                  }}
                />
                <Button variant="secondary" onClick={handleJoin}>Join</Button>
              </div>
              {joinError && <p className="text-sm text-destructive">{joinError}</p>}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-center">
          <div className={cn("relative w-full max-w-lg overflow-hidden rounded-2xl bg-zinc-900", "shadow-[0_25px_50px_-12px_rgba(0,0,0,0.25)]")}>
            <div className="aspect-video bg-zinc-800">
              <div className="flex h-full items-center justify-center">
                <Video className="size-20 text-zinc-600" />
              </div>
            </div>
            {/* Preview-only control bar — buttons are intentionally non-functional.
                pointer-events-none on the wrapper + disabled on each button prevents
                any click from reaching the handlers and sets cursor:not-allowed. */}
            <div
              className="flex items-center justify-center gap-4 bg-zinc-900 px-6 py-5"
              aria-label="Meeting preview controls — not interactive"
            >
              <button
                type="button"
                disabled
                title="Microphone (preview only)"
                aria-label="Microphone — preview only"
                className="flex size-12 cursor-not-allowed items-center justify-center rounded-full bg-zinc-700 text-white opacity-50"
              >
                <Mic className="size-5" />
              </button>
              <button
                type="button"
                disabled
                title="Camera (preview only)"
                aria-label="Camera — preview only"
                className="flex size-12 cursor-not-allowed items-center justify-center rounded-full bg-zinc-700 text-white opacity-50"
              >
                <Camera className="size-5" />
              </button>
              <button
                type="button"
                disabled
                title="End call (preview only)"
                aria-label="End call — preview only"
                className="flex size-12 cursor-not-allowed items-center justify-center rounded-full bg-red-500 text-white opacity-50"
              >
                <PhoneOff className="size-5" />
              </button>
            </div>
          </div>
        </div>
      </section>


      {/* Bottom section */}
      <section className="mt-16 grid gap-8 lg:grid-cols-2 lg:gap-12">
        <div className={cn("rounded-2xl border border-border bg-card p-6", "shadow-[0_1px_3px_0_rgba(0,0,0,0.08)]")}>
          <h2 className="text-xl font-semibold text-card-foreground">Host a meeting</h2>
          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={openNewMeetingModal}
              className={cn("flex w-full items-center gap-4 rounded-xl border border-border p-4 text-left", "transition-colors hover:bg-muted/50")}
            >
              <div className="flex size-10 items-center justify-center rounded-full bg-primary/10">
                <Zap className="size-5 text-primary" />
              </div>
              <div>
                <p className="font-medium text-card-foreground">Start instant meeting</p>
                <p className="text-sm text-muted-foreground">Create a meeting and share the link</p>
              </div>
            </button>
            <button
              type="button"
              onClick={openNewMeetingModal}
              className={cn("flex w-full items-center gap-4 rounded-xl border border-border p-4 text-left", "transition-colors hover:bg-muted/50")}
            >
              <div className="flex size-10 items-center justify-center rounded-full bg-primary/10">
                <Calendar className="size-5 text-primary" />
              </div>
              <div>
                <p className="font-medium text-card-foreground">Schedule in calendar</p>
                <p className="text-sm text-muted-foreground">Plan a meeting for later</p>
              </div>
            </button>
            <button
              type="button"
              onClick={openNewMeetingModal}
              className={cn("flex w-full items-center gap-4 rounded-xl border border-border p-4 text-left", "transition-colors hover:bg-muted/50")}
            >
              <div className="flex size-10 items-center justify-center rounded-full bg-primary/10">
                <Video className="size-5 text-primary" />
              </div>
              <div>
                <p className="font-medium text-card-foreground">Create meeting for later</p>
                <p className="text-sm text-muted-foreground">Generate a link to share anytime</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setTranscriptBrowserOpen(true)}
              className={cn("flex w-full items-center gap-4 rounded-xl border border-border p-4 text-left", "transition-all duration-200 hover:bg-primary/5 hover:border-primary/30")}
            >
              <div className="flex size-10 items-center justify-center rounded-full bg-primary/10">
                <FileText className="size-5 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-medium text-card-foreground">Meeting Transcripts</p>
                <p className="text-sm text-muted-foreground">View transcripts of past meetings</p>
              </div>
              {transcripts.length > 0 && (
                <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                  {transcripts.length}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-8">
          {/* Upcoming Meetings — from server, user-scoped */}
          <div className={cn("rounded-2xl border border-border bg-card p-6", "shadow-[0_1px_3px_0_rgba(0,0,0,0.08)]")}>
            <h2 className="text-xl font-semibold text-card-foreground">Upcoming Meetings</h2>
            <div className="mt-6 space-y-3">
              {dataLoading ? (
                /* Loading skeleton */
                [1, 2].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded-xl bg-muted/60" />
                ))
              ) : scheduledMeetings.length === 0 ? (
                <p className="text-sm text-muted-foreground">No upcoming meetings</p>
              ) : (
                scheduledMeetings.map((meeting) => (
                  <div key={meeting.id} className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <MeetingCard
                        title={meeting.name}
                        date={formatMeetingDateTime(meeting.scheduledAt)}
                        duration={`Code: ${meeting.code}`}
                        status="Scheduled"
                        onRejoin={() => {
                          const id = parseMeetingIdFromInput(meeting.code);
                          if (id) {
                            localStorage.setItem("meetingRole", "host");
                            localStorage.setItem("meetingDetails", JSON.stringify({
                              name: meeting.name, code: meeting.code,
                              date: new Date(meeting.scheduledAt).toISOString().substring(0, 10),
                              time: new Date(meeting.scheduledAt).toISOString().substring(11, 16),
                            }));
                            router.push(`/meeting/${id}`);
                          }
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteScheduled(meeting.id)}
                      title="Delete meeting"
                      className="shrink-0 flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Past Meetings */}
          <div className={cn("rounded-2xl border border-border bg-card p-6", "shadow-[0_1px_3px_0_rgba(0,0,0,0.08)]")}>
            <h2 className="text-xl font-semibold text-card-foreground">Past Meeting History</h2>
            <div className="mt-6 space-y-3">
              {dataLoading ? (
                /* Loading skeleton */
                [1, 2, 3].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded-xl bg-muted/60" />
                ))
              ) : pastMeetings.length === 0 ? (
                <p className="text-sm text-muted-foreground">No past meetings</p>
              ) : (
                pastMeetings.map((meeting) => (
                  <MeetingCard
                    key={meeting.id}
                    title={meeting.name}
                    date={formatMeetingDateTime(meeting.date, meeting.time)}
                    duration={`Code: ${meeting.code}`}
                    status="Completed"
                    onRejoin={() => {
                      const id = parseMeetingIdFromInput(meeting.code);
                      if (id) router.push(`/meeting/${id}`);
                    }}
                  />
                ))
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Modals */}
      <TranscriptBrowserModal
        open={transcriptBrowserOpen}
        onClose={() => setTranscriptBrowserOpen(false)}
      />
      <SavedTranscriptModal
        record={viewingTranscript}
        onClose={() => setViewingTranscript(null)}
      />
    </div>
  );
}
