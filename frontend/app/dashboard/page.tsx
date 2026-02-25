"use client";

import { useState, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MeetingCard } from "@/components/meeting/meeting-card";
import { resolveSessionAndMeetings, getMeetingsStorageKeys, clearAuthUserId, type MyMeeting } from "@/lib/api";
import { cn, parseMeetingIdFromInput, sanitizeMeetingCode, isValidMeetingId } from "@/lib/utils";
import {
  Calendar,
  Camera,
  Mic,
  PhoneOff,
  Plus,
  Video,
  Zap,
} from "lucide-react";

function formatMeetingDate(iso: string) {
  try {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  } catch {
    return iso;
  }
}

function formatMeetingDateTime(date: string, time: string) {
  try {
    const d = new Date(`${date}T${time}`);
    return isNaN(d.getTime()) ? `${date} ${time}` : d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return `${date} ${time}`;
  }
}

/** Generates a random meeting code in format xxx-xxx-xxx (letters and numbers). */
function generateMeetingCode(): string {
  const raw = Math.random().toString(36).substring(2, 11);
  const chars = raw.padEnd(9, "0").toLowerCase().replace(/[^a-z0-9]/g, "0");
  return `${chars.slice(0, 3)}-${chars.slice(3, 6)}-${chars.slice(6, 9)}`;
}

type LocalMeeting = { id: string; name: string; code: string; date: string; time: string };

export default function DashboardPage() {
  const router = useRouter();
  const [meetingCode, setMeetingCode] = useState("");
  const [joinError, setJoinError] = useState("");
  const [meetings, setMeetings] = useState<MyMeeting[]>([]);
  const [upcomingMeetings, setUpcomingMeetings] = useState<LocalMeeting[]>([]);
  const [pastMeetings, setPastMeetings] = useState<LocalMeeting[]>([]);

  const [newMeetingModalOpen, setNewMeetingModalOpen] = useState(false);
  const [meetingName, setMeetingName] = useState("");
  const [newMeetingCode, setNewMeetingCode] = useState("");
  const [meetingDate, setMeetingDate] = useState("");
  const [meetingTime, setMeetingTime] = useState("");
  const [createMeetingErrors, setCreateMeetingErrors] = useState<{ name?: string; date?: string; time?: string }>({});

  const pathname = usePathname();

  // Resolve session from API first, then set meetings and user-scoped localStorage. Prevents cross-user data.
  useEffect(() => {
    if (typeof window === "undefined" || pathname !== "/dashboard") return;
    resolveSessionAndMeetings()
      .then(({ meetings: apiMeetings }) => {
        setMeetings(apiMeetings);
        const keys = getMeetingsStorageKeys();
        if (keys) {
          try {
            const up = localStorage.getItem(keys.upcoming);
            const past = localStorage.getItem(keys.past);
            setUpcomingMeetings(up ? JSON.parse(up) : []);
            setPastMeetings(past ? JSON.parse(past) : []);
          } catch {
            setUpcomingMeetings([]);
            setPastMeetings([]);
          }
        } else {
          setUpcomingMeetings([]);
          setPastMeetings([]);
        }
      })
      .catch((err) => {
        console.log("[Dashboard] Session/meetings error:", err);
        clearAuthUserId();
        router.push("/sign-in");
      });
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

  function handleCreateMeeting() {
    const name = meetingName.trim();
    const date = meetingDate.trim();
    const time = meetingTime.trim();
    const code = sanitizeMeetingCode(newMeetingCode) || sanitizeMeetingCode(generateMeetingCode());

    const errors: { name?: string; date?: string; time?: string } = {};
    if (!name) errors.name = "Meeting name is required";
    if (!date) errors.date = "Please select a date";
    if (!time) errors.time = "Please select a time";

    if (Object.keys(errors).length > 0) {
      setCreateMeetingErrors(errors);
      return;
    }
    if (!isValidMeetingId(code)) {
      setCreateMeetingErrors({ ...errors, name: "Invalid meeting code format" });
      return;
    }

    setCreateMeetingErrors({});
    const scheduledTime = new Date(`${date}T${time}`);
    const now = new Date();
    const newMeeting: LocalMeeting = { id: String(Date.now()), name, code, date, time };

    if (typeof window !== "undefined") {
      localStorage.setItem("meetingRole", "host");
      localStorage.setItem(
        "meetingDetails",
        JSON.stringify({ name, code, date, time })
      );
      const keys = getMeetingsStorageKeys();
      if (keys) {
        if (scheduledTime > now) {
          const nextUpcoming = [...upcomingMeetings, newMeeting];
          setUpcomingMeetings(nextUpcoming);
          localStorage.setItem(keys.upcoming, JSON.stringify(nextUpcoming));
        } else {
          const nextPast = [...pastMeetings, newMeeting];
          setPastMeetings(nextPast);
          localStorage.setItem(keys.past, JSON.stringify(nextPast));
        }
      }
    }
    closeNewMeetingModal();
    router.push(`/meeting/${code}`);
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* New Meeting Modal */}
      {newMeetingModalOpen
        ? (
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
                {createMeetingErrors.name
                  ? <p className="mt-1 text-sm text-destructive">{createMeetingErrors.name}</p>
                  : null}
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
                />
                <p className="mt-1 text-xs text-muted-foreground">Auto-generated; you can edit if needed.</p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="meeting-date" className="mb-1.5 block text-sm font-medium text-muted-foreground">
                    Date
                  </label>
                  <Input
                    id="meeting-date"
                    type="date"
                    value={meetingDate}
                    onChange={(e) => {
                      setMeetingDate(e.target.value);
                      if (createMeetingErrors.date) setCreateMeetingErrors((prev) => ({ ...prev, date: undefined }));
                    }}
                    className="rounded-xl"
                    error={!!createMeetingErrors.date}
                  />
                  {createMeetingErrors.date
                    ? <p className="mt-1 text-sm text-destructive">{createMeetingErrors.date}</p>
                    : null}
                </div>
                <div>
                  <label htmlFor="meeting-time" className="mb-1.5 block text-sm font-medium text-muted-foreground">
                    Time
                  </label>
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
                  {createMeetingErrors.time
                    ? <p className="mt-1 text-sm text-destructive">{createMeetingErrors.time}</p>
                    : null}
                </div>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <Button variant="secondary" onClick={closeNewMeetingModal}>
                Cancel
              </Button>
              <Button onClick={handleCreateMeeting}>
                Create meeting
              </Button>
            </div>
          </div>
        </div>
        )
        : null}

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
                <Button variant="secondary" onClick={handleJoin}>
                  Join
                </Button>
              </div>
              {joinError && (
                <p className="text-sm text-destructive">{joinError}</p>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-center">
          <div
            className={cn(
              "relative w-full max-w-lg overflow-hidden rounded-2xl bg-zinc-900",
              "shadow-[0_25px_50px_-12px_rgba(0,0,0,0.25)]"
            )}
          >
            <div className="aspect-video bg-zinc-800">
              <div className="flex h-full items-center justify-center">
                <Video className="size-20 text-zinc-600" />
              </div>
            </div>
            <div className="flex items-center justify-center gap-4 bg-zinc-900 px-6 py-5">
              <button
                type="button"
                className="flex size-12 items-center justify-center rounded-full bg-zinc-700 text-white transition-colors hover:bg-zinc-600"
                aria-label="Microphone"
              >
                <Mic className="size-5" />
              </button>
              <button
                type="button"
                className="flex size-12 items-center justify-center rounded-full bg-zinc-700 text-white transition-colors hover:bg-zinc-600"
                aria-label="Camera"
              >
                <Camera className="size-5" />
              </button>
              <button
                type="button"
                className="flex size-12 items-center justify-center rounded-full bg-red-500 text-white transition-colors hover:bg-red-600"
                aria-label="End call"
              >
                <PhoneOff className="size-5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom section */}
      <section className="mt-16 grid gap-8 lg:grid-cols-2 lg:gap-12">
        <div
          className={cn(
            "rounded-2xl border border-border bg-card p-6",
            "shadow-[0_1px_3px_0_rgba(0,0,0,0.08)]"
          )}
        >
          <h2 className="text-xl font-semibold text-card-foreground">
            Host a meeting
          </h2>
          <div className="mt-6 space-y-3">
            <button
              type="button"
              className={cn(
                "flex w-full items-center gap-4 rounded-xl border border-border p-4 text-left",
                "transition-colors hover:bg-muted/50"
              )}
            >
              <div className="flex size-10 items-center justify-center rounded-full bg-primary/10">
                <Zap className="size-5 text-primary" />
              </div>
              <div>
                <p className="font-medium text-card-foreground">
                  Start instant meeting
                </p>
                <p className="text-sm text-muted-foreground">
                  Create a meeting and share the link
                </p>
              </div>
            </button>
            <button
              type="button"
              className={cn(
                "flex w-full items-center gap-4 rounded-xl border border-border p-4 text-left",
                "transition-colors hover:bg-muted/50"
              )}
            >
              <div className="flex size-10 items-center justify-center rounded-full bg-primary/10">
                <Calendar className="size-5 text-primary" />
              </div>
              <div>
                <p className="font-medium text-card-foreground">
                  Schedule in calendar
                </p>
                <p className="text-sm text-muted-foreground">
                  Plan a meeting for later
                </p>
              </div>
            </button>
            <button
              type="button"
              className={cn(
                "flex w-full items-center gap-4 rounded-xl border border-border p-4 text-left",
                "transition-colors hover:bg-muted/50"
              )}
            >
              <div className="flex size-10 items-center justify-center rounded-full bg-primary/10">
                <Video className="size-5 text-primary" />
              </div>
              <div>
                <p className="font-medium text-card-foreground">
                  Create meeting for later
                </p>
                <p className="text-sm text-muted-foreground">
                  Generate a link to share anytime
                </p>
              </div>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-8">
          <div
            className={cn(
              "rounded-2xl border border-border bg-card p-6",
              "shadow-[0_1px_3px_0_rgba(0,0,0,0.08)]"
            )}
          >
            <h2 className="text-xl font-semibold text-card-foreground">
              Upcoming Meetings
            </h2>
            <div className="mt-6 space-y-3">
              {upcomingMeetings.length === 0 ? (
                <p className="text-sm text-muted-foreground">No upcoming meetings</p>
              ) : (
                upcomingMeetings.map((meeting) => (
                  <MeetingCard
                    key={meeting.id}
                    title={meeting.name}
                    date={formatMeetingDateTime(meeting.date, meeting.time)}
                    duration={`Code: ${meeting.code}`}
                    status="Scheduled"
                    onRejoin={() => {
                    const id = parseMeetingIdFromInput(meeting.code);
                    if (id) router.push(`/meeting/${id}`);
                  }}
                  />
                ))
              )}
            </div>
          </div>
          <div
            className={cn(
              "rounded-2xl border border-border bg-card p-6",
              "shadow-[0_1px_3px_0_rgba(0,0,0,0.08)]"
            )}
          >
            <h2 className="text-xl font-semibold text-card-foreground">
              Past Meeting History
            </h2>
            <div className="mt-6 space-y-3">
              {pastMeetings.length === 0 ? (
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
    </div>
  );
}
