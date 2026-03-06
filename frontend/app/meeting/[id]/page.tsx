"use client";

import { useEffect, useCallback, useState, useRef, useMemo } from "react";

import { useParams, useRouter } from "next/navigation";
import {
  PhoneOff,
  Mic,
  MicOff,
  Video,
  VideoOff,
  Volume2,
  FileText,
  Users,
  AlertTriangle,
  X,
  MessageCircle,
  Captions,
  Hand,
  MonitorUp,
  MoreHorizontal,
  Info,
  Shield,
} from "lucide-react";
import { isValidMeetingId } from "@/lib/utils";
import { saveTranscript, writeGuestAttended, getAuthUserId } from "@/lib/api";
import { useWebRTCMeeting } from "@/hooks/useWebRTCMeeting";
import { useTranscript, type Speaker } from "@/hooks/use-transcript";
import { TranscriptModal } from "@/components/meeting/transcript-modal";
import { VideoTile } from "@/components/meeting/video-tile";
import { InCallChat, type ChatMessage } from "@/components/meeting/in-call-chat";

type MeetingDetails = { name: string; code: string; date: string; time: string };
type Participant = { socketId: string; userId: string; username: string };

export default function MeetingPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();

  const rawId = typeof params.id === "string" ? params.id : params.id?.[0] ?? "";
  const meetingId = isValidMeetingId(rawId) ? rawId : "";

  const {
    mediaError,
    autoplayBlocked,
    hasRemoteStream,
    perPeerStreams,
    localVideoRef,
    socketRef,
    leave: leaveMeeting,
    toggleMute,
    toggleCamera,
    unlockAutoplay,
    muted,
    cameraOff,
    remoteMuted,
    roomFull,
    roomFullRetrying,
    socketConnected,
    iceConnectionState,
  } = useWebRTCMeeting({ meetingId });

  // ── Role determination — CLIENT ONLY ─────────────────────────────────────
  // MUST use state + useEffect, never computed inline during render.
  // Server always renders "guest" (safe default); client reads localStorage
  // after mount and corrects the value in one synchronous paint.
  // This eliminates the SSR/CSR hydration mismatch.
  const [role, setRole] = useState<Speaker>("guest");
  useEffect(() => {
    // This runs only on the client, after the initial render matches the server.
    if (localStorage.getItem("meetingRole") === "host") setRole("host");
  }, []);

  // ── Transcript hook ───────────────────────────────────────────────────────
  const { lines, fullText, speechSupported, interimText } = useTranscript({ roomId: meetingId, role, socketRef });
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  // Tracks whether the user has dismissed the "speech not supported" banner
  const [speechBannerDismissed, setSpeechBannerDismissed] = useState(false);
  // Ref always holds the latest lines array so the beacon closure reads fresh data
  const linesRef = useRef(lines);
  useEffect(() => { linesRef.current = lines; }, [lines]);
  // Single save gate — whichever path fires first sets this to true
  const transcriptSavedRef = useRef(false);

  // ── Meeting metadata ──────────────────────────────────────────────────────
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
    } catch { /* ignore */ }
  }, []);

  const [participants, setParticipants] = useState<Participant[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const currentUserIdRef = useRef<string | null>(null);
  if (currentUserIdRef.current === null && typeof window !== "undefined") {
    currentUserIdRef.current = getAuthUserId();
  }
  const currentUserId = currentUserIdRef.current;

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !meetingId) return;
    const onParticipants = (list: Participant[]) => setParticipants(list);
    const onUserJoined = (p: { userId: string; username: string; socketId: string }) =>
      setParticipants((prev) => (prev.some((x) => x.socketId === p.socketId) ? prev : [...prev, p]));
    const onPeerLeft = ({ socketId }: { socketId?: string }) =>
      socketId && setParticipants((prev) => prev.filter((x) => x.socketId !== socketId));
    socket.on("participants", onParticipants);
    socket.on("user-joined", onUserJoined);
    socket.on("peer-left", onPeerLeft);
    socket.emit("get-participants");
    return () => {
      socket.off("participants", onParticipants);
      socket.off("user-joined", onUserJoined);
      socket.off("peer-left", onPeerLeft);
    };
  }, [meetingId, socketConnected]);

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !meetingId) return;
    const onChat = (m: { userId: string; username: string; text: string; time: string }) =>
      setChatMessages((prev) => [
        ...prev,
        {
          id: `${m.time}-${prev.length}`,
          userId: m.userId,
          username: m.username,
          text: m.text,
          time: m.time,
          isOwn: (currentUserId ?? "") === m.userId,
        },
      ]);
    socket.on("chat-message", onChat);
    return () => socket.off("chat-message", onChat);
  }, [meetingId, currentUserId, socketConnected]);

  const sendChatMessage = useCallback(
    (text: string) => {
      const socket = socketRef.current;
      if (!socket || !meetingId) return;
      const time = new Date().toISOString();
      setChatMessages((prev) => [
        ...prev,
        {
          id: `own-${Date.now()}`,
          userId: currentUserId ?? "",
          username: "You",
          text,
          time,
          isOwn: true,
        },
      ]);
      socket.emit("chat-message", { roomId: meetingId, text });
    },
    [meetingId, currentUserId]
  );

  // ── Leave + save transcript ───────────────────────────────────────────────
  const handleLeave = useCallback(async () => {
    leaveMeeting();

    if (!transcriptSavedRef.current && linesRef.current.length > 0 && meetingId) {
      transcriptSavedRef.current = true;
      const name = meetingDetails?.name ?? meetingId;
      // Serialize structured lines to the "Speaker: text" string format the DB expects
      const text = linesRef.current
        .map((l) => `${l.speaker === "host" ? "Host" : "Guest"}: ${l.text}`)
        .join("\n");
      try {
        await saveTranscript(meetingId, name, text);
      } catch (e) {
        console.warn("[transcript] save failed:", e);
      }
    }

    // If the user joined as a guest, record this meeting in their user-scoped
    // attended list so it appears in their dashboard Past Meetings.
    // Hosts are already tracked via scheduled_meetings on the server.
    if (role === "guest" && meetingId) {
      const userId = getAuthUserId();
      if (userId) {
        const today = new Date().toISOString().substring(0, 10);
        const now = new Date().toISOString().substring(11, 16);
        writeGuestAttended(userId, {
          id: meetingId,
          name: meetingDetails?.name ?? meetingId,
          code: meetingDetails?.code ?? meetingId,
          date: meetingDetails?.date ?? today,
          time: meetingDetails?.time ?? now,
        });
      }
    }

    router.push("/dashboard");
  }, [meetingId, router, leaveMeeting, fullText, meetingDetails, role]);

  // ── Auto-save transcript on tab close / crash ─────────────────────────────
  // navigator.sendBeacon() is the only API that reliably fires during page unload.
  // It's fire-and-forget (no await), survives tab close, and doesn't block unload.
  // We use a ref so the closure always reads the *latest* fullText without having
  // to re-register the listener on every render.
  const fullTextRef = useRef(fullText);
  useEffect(() => { fullTextRef.current = fullText; }, [fullText]);
  const meetingDetailsRef = useRef(meetingDetails);
  useEffect(() => { meetingDetailsRef.current = meetingDetails; }, [meetingDetails]);

  useEffect(() => {
    if (!meetingId) return;
    // Beacon goes through the Next.js rewrite proxy (/api/*) — works on any tunnel
    const beaconUrl = `/api/transcripts`;

    function handleUnload() {
      if (transcriptSavedRef.current) return; // handleLeave already saved — skip
      if (linesRef.current.length === 0) return; // nothing to save
      transcriptSavedRef.current = true; // gate: prevent any future duplicate
      const name = meetingDetailsRef.current?.name ?? meetingId;
      // Send structured transcript (array of objects)
      const payload = JSON.stringify({ meetingId, meetingName: name, transcript: linesRef.current });
      navigator.sendBeacon(beaconUrl, new Blob([payload], { type: "application/json" }));
    }

    window.addEventListener("beforeunload", handleUnload);
    return () => window.removeEventListener("beforeunload", handleUnload);
  }, [meetingId]); // register once, refs handle latest values

  const displayDate =
    meetingDetails?.date && meetingDetails?.time
      ? new Date(`${meetingDetails.date}T${meetingDetails.time}`).toLocaleString("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
      })
      : meetingDetails?.date ?? "";
  const meetingCodeDisplay = meetingDetails?.code ?? meetingId;

  // ── Mic permission error screen ───────────────────────────────────────────
  if (mediaError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-950 px-4">
        <div className="w-full max-w-md rounded-2xl border border-red-800/40 bg-neutral-900 p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-900/40">
            <MicOff className="size-8 text-red-400" />
          </div>
          <h2 className="mb-2 text-xl font-semibold text-white">
            Microphone / Camera Access Required
          </h2>
          <p className="mb-6 text-sm leading-relaxed text-red-300">{mediaError}</p>
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full rounded-xl bg-blue-600 py-3 text-sm font-medium text-white transition hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-400"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={() => router.push("/dashboard")}
              className="w-full rounded-xl bg-neutral-700 py-3 text-sm font-medium text-white transition hover:bg-neutral-600 focus:outline-none focus:ring-2 focus:ring-neutral-500"
            >
              Back to Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  const guestLabel = role === "host" ? "Guest" : "Host";
  const localLabel = role === "host" ? "You · Host" : "You · Guest";

  // Filter self out so the grid only counts actual *other* participants.
  const ownSocketId = socketRef.current?.id ?? "";
  const otherParticipants = useMemo(
    () => participants.filter((p) => p.socketId !== ownSocketId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [participants, ownSocketId],
  );
  const otherCount = otherParticipants.length;
  const totalParticipants = 1 + otherCount;

  // Dynamic grid layout based on the number of connected peer streams.
  const peerStreamEntries = useMemo(
    () => [...perPeerStreams.entries()],
    [perPeerStreams],
  );
  const isSingleParticipant = otherCount === 0;
  // Grid columns — remote peers only (self is in the PiP corner, not the grid)
  const gridColumns =
    otherCount <= 1 ? 1
    : otherCount <= 4 ? 2
    : otherCount <= 9 ? 3
    : 4;
  const localIsSpeaking = lines.length > 0 && !!interimText && lines[lines.length - 1]?.speaker === role;
  const remoteIsSpeaking = lines.length > 0 && !!interimText && lines[lines.length - 1]?.speaker !== role;
  const [timeStr, setTimeStr] = useState("");
  const [callElapsed, setCallElapsed] = useState("00:00:00");
  const joinTimeRef = useRef<number | null>(null);
  useEffect(() => {
    const fmt = () => new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    setTimeStr(fmt());
    const id = setInterval(() => setTimeStr(fmt()), 30_000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (socketConnected && joinTimeRef.current === null) joinTimeRef.current = Date.now();
    if (!socketConnected) joinTimeRef.current = null;
  }, [socketConnected]);
  useEffect(() => {
    if (joinTimeRef.current === null) return;
    const formatElapsed = () => {
      const s = Math.floor((Date.now() - joinTimeRef.current!) / 1000);
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const sec = s % 60;
      return [h, m, sec].map((n) => n.toString().padStart(2, "0")).join(":");
    };
    setCallElapsed(formatElapsed());
    const id = setInterval(() => setCallElapsed(formatElapsed()), 1000);
    return () => clearInterval(id);
  }, [socketConnected]);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#202124] text-white">
      {/* Full-viewport overlays */}
      {roomFullRetrying && !hasRemoteStream && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-[#202124]">
          <div className="relative flex h-24 w-24 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-700 opacity-30" />
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-neutral-800">
              <Users className="size-7 text-blue-400" />
            </div>
          </div>
          <div className="text-center">
            <p className="text-base font-medium text-blue-300">Reconnecting…</p>
            <p className="mt-1 text-sm text-neutral-500">Retrying to join the meeting room</p>
          </div>
        </div>
      )}
      {roomFull && !hasRemoteStream && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-[#202124] px-6">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-red-900/40">
            <PhoneOff className="size-7 text-red-400" />
          </div>
          <div className="text-center">
            <p className="text-lg font-semibold text-white">Meeting is full</p>
            <p className="mt-1 text-sm text-neutral-400">
              This meeting has reached its participant limit. Please try again later.
            </p>
          </div>
          <button
            type="button"
            onClick={() => router.push("/dashboard")}
            className="rounded-xl bg-neutral-700 px-6 py-2.5 text-sm font-medium text-white transition hover:bg-neutral-600"
          >
            Back to Dashboard
          </button>
        </div>
      )}
      {/* Full-screen overlay only while connecting or getting media — once in the room, show main UI */}
      {!socketConnected && !roomFull && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-[#202124]">
          <div className="relative flex h-24 w-24 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-600/30" />
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-neutral-800">
              <Users className="size-7 text-neutral-500" />
            </div>
          </div>
          <p className="text-base font-medium text-neutral-300">Connecting to meeting…</p>
        </div>
      )}

      {/* Left: main video area */}
      <div className="relative flex min-w-0 flex-1 flex-col bg-[#202124]">
        {/* Header — Meet-style: title, time | duration, participant count */}
        <header className="absolute left-0 right-0 top-0 z-20 flex items-center justify-between gap-4 px-6 py-4">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-medium tracking-tight text-white">
              {meetingDetails?.name || "Meeting Room"}
            </h1>
            <p className="mt-0.5 text-sm text-neutral-400">
              {timeStr} · <span className="font-mono tabular-nums">{callElapsed}</span>
              {meetingCodeDisplay && (
                <span className="text-neutral-500"> · {meetingCodeDisplay}</span>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {lines.length > 0 && interimText && (
              <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-1 text-xs font-medium text-emerald-400">
                <Mic className="size-3" />
                {lines[lines.length - 1]?.speaker === "host" ? "Host" : "Guest"} speaking
              </span>
            )}
            <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-sm text-white">
              <Users className="size-4 text-neutral-300" />
              <span className="font-medium tabular-nums">{totalParticipants}</span>
            </span>
          </div>
        </header>

        {/* Main content — remote peer grid (self-view is in the PiP corner) */}
        <div className="flex flex-1 min-h-0 items-center justify-center p-3 pt-20 pb-24">
          {isSingleParticipant ? (
            /* ── Alone: waiting state ── */
            <div className="flex flex-col items-center gap-4 text-center">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-neutral-800/80">
                <Users className="size-9 text-neutral-500" />
              </div>
              <div>
                <p className="text-base font-medium text-neutral-300">Waiting for others to join…</p>
                <p className="mt-1 font-mono text-sm text-neutral-600">{meetingCodeDisplay}</p>
              </div>
              <div className="flex items-center gap-2 rounded-full bg-white/5 px-4 py-2 text-xs">
                <span className={socketConnected ? "text-emerald-400" : "text-amber-400"}>
                  {socketConnected ? "Connected" : "Connecting…"}
                </span>
                <span className="text-neutral-600">·</span>
                <span className="text-neutral-500">ICE: {iceConnectionState ?? "—"}</span>
              </div>
            </div>
          ) : (
            /* ── Remote peers: centered 16:9 grid that scales with participant count ── */
            <div
              style={{
                display: "grid",
                gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))`,
                gap: "8px",
                width: "100%",
                maxWidth: otherCount === 1 ? "min(100%, 960px)" : "100%",
                transition: "grid-template-columns 0.3s ease",
              }}
            >
              {/* Connected remote streams */}
              {peerStreamEntries.map(([socketId, peerStream]) => {
                const participant = otherParticipants.find((p) => p.socketId === socketId);
                return (
                  <VideoTile
                    key={socketId}
                    stream={peerStream}
                    label={participant?.username ?? guestLabel}
                    muted={remoteMuted}
                    aspectRatio="16/9"
                    isSpeaking={remoteIsSpeaking}
                  />
                );
              })}

              {/* Connecting placeholders — peer in room but stream not yet ready */}
              {otherParticipants
                .filter((p) => !peerStreamEntries.some(([id]) => id === p.socketId))
                .map((p) => (
                  <div
                    key={p.socketId}
                    className="aspect-video w-full rounded-2xl bg-neutral-800/60 flex flex-col items-center justify-center gap-3"
                  >
                    <div className="relative flex h-14 w-14 items-center justify-center">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-500/20" />
                      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-neutral-700">
                        <Users className="size-5 text-neutral-400" />
                      </div>
                    </div>
                    <p className="text-sm font-medium text-neutral-300">{p.username}</p>
                    <p className="text-xs text-neutral-500">Connecting…</p>
                  </div>
                ))}
            </div>
          )}
        </div>

        {/* Autoplay unlock banner */}
        {autoplayBlocked && (
          <div className="absolute left-0 right-0 top-16 z-30 flex items-center justify-between gap-4 border-b border-white/5 bg-amber-950/90 px-6 py-3 backdrop-blur-sm">
            <p className="text-sm text-amber-200">
              Remote audio is blocked. Click to enable.
            </p>
            <button
              type="button"
              onClick={unlockAutoplay}
              className="flex shrink-0 items-center gap-2 rounded-full bg-amber-500 px-4 py-2 text-sm font-medium text-black transition-colors hover:bg-amber-400"
            >
              <Volume2 className="size-4" />
              Enable Audio
            </button>
          </div>
        )}

        {/* Speech API not supported banner */}
        {!speechSupported && !speechBannerDismissed && (
          <div
            className={[
              "absolute left-0 right-0 z-30 flex items-start justify-between gap-3 border-b border-white/5 px-5 py-3 backdrop-blur-sm",
              "bg-neutral-900/95",
              autoplayBlocked ? "top-28" : "top-16",
            ].join(" ")}
            role="alert"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
              <div>
                <p className="text-sm font-medium text-neutral-200">
                  Live transcript is not available in this browser
                </p>
                <p className="mt-0.5 text-xs text-neutral-400">
                  Supported in Chrome and Edge. You can still see the other peer&apos;s transcript.
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setSpeechBannerDismissed(true)}
              className="mt-0.5 shrink-0 rounded-full p-1.5 text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="size-4" />
            </button>
          </div>
        )}

      <TranscriptModal
        open={transcriptOpen}
        onClose={() => setTranscriptOpen(false)}
        meetingName={meetingDetails?.name ?? meetingId}
        lines={lines}
        interimText={interimText}
        role={role}
      />

        {/* Self-view PiP — fixed size, anchored just above the Leave button */}
        <div
          className="absolute right-4 z-30 overflow-hidden rounded-xl border border-white/10 bg-neutral-900 shadow-2xl"
          style={{ bottom: "5.25rem", width: "11rem", aspectRatio: "16/9" }}
        >
          <VideoTile
            videoRef={localVideoRef}
            label={localLabel}
            muted={muted}
            isLocal
            cameraOff={cameraOff}
            aspectRatio="fill"
            className="h-full w-full"
            isSpeaking={localIsSpeaking}
          />
        </div>

        {/* Bottom bar — Meet-style: centered controls, Leave right */}
        <div className="absolute bottom-0 left-0 right-0 z-40 flex items-center justify-between gap-6 border-t border-white/5 bg-[#202124] px-6 py-4">
          <div className="flex w-24 items-center justify-start">
            <span className="font-mono text-sm tabular-nums text-neutral-500">{callElapsed}</span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              id="btn-toggle-mute"
              onClick={toggleMute}
              aria-label={muted ? "Unmute" : "Mute"}
              className={[
                "flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
                muted ? "bg-red-600 text-white hover:bg-red-500" : "bg-white/10 text-white hover:bg-white/20",
              ].join(" ")}
            >
              {muted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
            </button>
            <button
              type="button"
              id="btn-toggle-camera"
              onClick={toggleCamera}
              aria-label={cameraOff ? "Camera on" : "Camera off"}
              className={[
                "flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
                cameraOff ? "bg-red-600 text-white hover:bg-red-500" : "bg-white/10 text-white hover:bg-white/20",
              ].join(" ")}
            >
              {cameraOff ? <VideoOff className="size-5" /> : <Video className="size-5" />}
            </button>
            <button type="button" aria-label="Share screen" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors duration-150 hover:bg-white/20">
              <MonitorUp className="size-5" />
            </button>
            <button type="button" aria-label="Raise hand" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors duration-150 hover:bg-white/20">
              <Hand className="size-5" />
            </button>
            <button type="button" aria-label="Closed captions" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors duration-150 hover:bg-white/20">
              <Captions className="size-5" />
            </button>
            <button type="button" aria-label="More options" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors duration-150 hover:bg-white/20">
              <MoreHorizontal className="size-5" />
            </button>
          </div>

          <div className="flex w-24 items-center justify-end gap-1">
            <button
              type="button"
              id="btn-leave-meeting"
              onClick={handleLeave}
              aria-label="Leave call"
              className="flex items-center gap-2 rounded-full bg-red-600 px-5 py-2.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-red-500"
            >
              <PhoneOff className="size-5" />
              Leave
            </button>
            <button
              type="button"
              aria-label="Transcript"
              onClick={() => setTranscriptOpen((v) => !v)}
              className={[
                "relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
                transcriptOpen ? "bg-white/20 text-white" : "text-neutral-400 hover:bg-white/10 hover:text-white",
              ].join(" ")}
            >
              <FileText className="size-5" />
              {lines.length > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-blue-500 px-1 text-[10px] font-medium text-white">
                  {lines.length > 99 ? "99+" : lines.length}
                </span>
              )}
            </button>
            <button type="button" aria-label="Info" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-neutral-400 transition-colors duration-150 hover:bg-white/10 hover:text-white">
              <Info className="size-5" />
            </button>
            <button
              type="button"
              aria-label="Chat"
              onClick={() => setChatOpen((v) => !v)}
              className={[
                "relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
                chatOpen ? "bg-white/20 text-white" : "text-neutral-400 hover:bg-white/10 hover:text-white",
              ].join(" ")}
            >
              <MessageCircle className="size-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Right panel: In-call messages */}
      <InCallChat
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        messages={chatMessages}
        onSend={sendChatMessage}
        currentUsername={localLabel}
      />
    </div>
  );
}
