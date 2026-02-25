"use client";

import { useEffect, useCallback, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { PhoneOff, Mic, MicOff } from "lucide-react";
import { isValidMeetingId } from "@/lib/utils";
import { getMeetingsStorageKeys } from "@/lib/api";
import { useWebRTCMeeting } from "@/hooks/useWebRTCMeeting";

type MeetingDetails = { name: string; code: string; date: string; time: string };

export default function MeetingPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();

  // Room id is exactly the path param — never a full URL
  const rawId = typeof params.id === "string" ? params.id : params.id?.[0] ?? "";
  const meetingId = isValidMeetingId(rawId) ? rawId : "";

  const {
    mediaError,
    hasRemoteStream,
    localVideoRef,
    remoteVideoRef,
    leave: leaveMeeting,
    toggleMute,
    muted,
  } = useWebRTCMeeting({ meetingId });

  useEffect(() => {
    if (!rawId) return;
    if (!isValidMeetingId(rawId)) router.replace("/dashboard");
  }, [rawId, router]);

  const [meetingDetails, setMeetingDetails] = useState<MeetingDetails | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem("meetingDetails");
      if (raw) {
        const parsed = JSON.parse(raw) as MeetingDetails;
        if (parsed?.name && parsed?.code) {
          setMeetingDetails({
            name: parsed.name,
            code: parsed.code,
            date: typeof parsed.date === "string" ? parsed.date : "",
            time: typeof parsed.time === "string" ? parsed.time : "",
          });
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const handleLeave = useCallback(() => {
    leaveMeeting();
    if (typeof window !== "undefined" && meetingId) {
      const keys = getMeetingsStorageKeys();
      if (keys) {
        try {
          const upcomingRaw = localStorage.getItem(keys.upcoming);
          const pastRaw = localStorage.getItem(keys.past);
          const upcoming: MeetingDetails[] = upcomingRaw ? JSON.parse(upcomingRaw) : [];
          const past: MeetingDetails[] = pastRaw ? JSON.parse(pastRaw) : [];
          const localMeeting = upcoming.find((m) => m.code === meetingId);
          if (localMeeting) {
            const nextUpcoming = upcoming.filter((m) => m.code !== meetingId);
            const nextPast = [...past, localMeeting];
            localStorage.setItem(keys.upcoming, JSON.stringify(nextUpcoming));
            localStorage.setItem(keys.past, JSON.stringify(nextPast));
          }
        } catch {
          // ignore
        }
      }
    }
    router.push("/dashboard");
  }, [meetingId, router, leaveMeeting]);

  const displayDate =
    meetingDetails?.date && meetingDetails?.time
      ? new Date(`${meetingDetails.date}T${meetingDetails.time}`).toLocaleString("en-US", {
          dateStyle: "medium",
          timeStyle: "short",
        })
      : meetingDetails?.date ?? "";
  const meetingCodeDisplay = meetingDetails?.code ?? meetingId;

  if (mediaError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-950 text-white">
        <div className="text-center">
          <p className="text-red-400">{mediaError}</p>
          <button
            type="button"
            onClick={() => router.push("/dashboard")}
            className="mt-4 rounded-lg bg-neutral-700 px-4 py-2 hover:bg-neutral-600"
          >
            Back to dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-950 text-white">
      <header className="flex items-center justify-between border-b border-neutral-800 bg-neutral-900/90 px-6 py-4">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-medium text-white">
            {meetingDetails?.name || "Meeting"}
          </h1>
          {(displayDate || meetingDetails?.time) && (
            <p className="text-xs text-neutral-400">{displayDate || meetingDetails?.time}</p>
          )}
        </div>
        {meetingCodeDisplay && (
          <div className="shrink-0 rounded-full bg-neutral-800 px-4 py-2 font-mono text-sm text-neutral-300">
            {meetingCodeDisplay}
          </div>
        )}
      </header>

      <main className="grid flex-1 grid-cols-1 gap-6 p-6 pb-24 lg:grid-cols-2">
        <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-neutral-900">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full object-cover rounded-2xl"
          />
          <span className="absolute bottom-2 left-2 rounded bg-black/60 px-2 py-1 text-xs text-white">
            You
          </span>
        </div>

        <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-neutral-900">
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="h-full w-full object-cover rounded-2xl"
          />
          {!hasRemoteStream && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-neutral-900 text-neutral-500 pointer-events-none">
              <div className="h-16 w-16 animate-pulse rounded-full bg-neutral-700" />
              <p className="text-sm">Waiting for others to join</p>
            </div>
          )}
          <span className="absolute bottom-2 left-2 rounded bg-black/60 px-2 py-1 text-xs text-white">
            Guest
          </span>
        </div>
      </main>

      <div className="fixed bottom-6 left-1/2 flex -translate-x-1/2 items-center justify-center gap-4 rounded-full border border-neutral-700/50 bg-neutral-900/80 px-6 py-3 shadow-xl backdrop-blur-md">
        <button
          type="button"
          onClick={toggleMute}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-neutral-700/80 text-white transition-transform hover:scale-105 hover:bg-neutral-600 focus:outline-none focus:ring-2 focus:ring-neutral-500"
          aria-label={muted ? "Unmute" : "Mute"}
        >
          {muted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
        </button>
        <button
          type="button"
          onClick={handleLeave}
          className="flex h-12 items-center gap-2 rounded-full bg-red-600 px-5 text-white transition-transform hover:scale-105 hover:bg-red-500 focus:outline-none focus:ring-2 focus:ring-red-400"
          aria-label="Leave meeting"
        >
          <PhoneOff className="size-5" />
          Leave
        </button>
      </div>
    </div>
  );
}
