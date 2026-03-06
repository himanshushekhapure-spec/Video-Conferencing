"use client";

/**
 * useWebRTCMeeting — production-grade 1:1 WebRTC meeting hook
 *
 * Architecture fix (was the root cause of "Waiting for others to join" forever):
 *
 *   BEFORE (broken):
 *     socket.connect → createPeerConnectionOnce() → if (!localStream) return
 *     → join-room never emitted → start-offer never received → call never starts
 *
 *   NOW (correct):
 *     socket.connect → join-room emitted immediately
 *     media acquired  → PC created + tracks added + hasStream flag set
 *     start-offer received → PC guaranteed to exist → createOffer → ...
 *
 * Signaling flow:
 *   Host (first peer):
 *     join-room → [wait] → start-offer → createOffer → setLocal → emit offer
 *   Guest (second peer):
 *     join-room → receive offer → createPC+addTracks → setRemote → createAnswer
 *                → setLocal → emit answer
 *   Host:
 *     receive answer → setRemote → ICE exchange → connected
 */

import { useEffect, useRef, useState, useCallback } from "react";
import { io, type Socket } from "socket.io-client";
import { getAuthUserId } from "@/lib/api";
import { useMediaDevices } from "./useMediaDevices";
import { useAdaptiveBitrate } from "./useAdaptiveBitrate";

// Socket always connects to the same origin as the page.
// Next.js rewrites /socket.io/* → http://localhost:5000/socket.io/* so this
// works on localhost AND through the Cloudflare frontend tunnel — no env-var
// needed on the remote peer's machine.
const SOCKET_URL =
  typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

// ── ICE / TURN configuration ─────────────────────────────────────────────────
//
// TURN credentials are fetched dynamically from our backend (/api/turn-credentials),
// which calls the Metered API using the secret key. This guarantees fresh, working
// TURN servers every time. Fallback STUN servers are used if fetch fails.
const FALLBACK_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

let _cachedIceServers: RTCIceServer[] | null = null;
let _cacheTime = 0;
const ICE_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

async function fetchIceServers(): Promise<RTCIceServer[]> {
  if (_cachedIceServers && Date.now() - _cacheTime < ICE_CACHE_TTL) {
    return _cachedIceServers;
  }
  try {
    const res = await fetch("/api/turn-credentials");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const servers = await res.json();
    if (Array.isArray(servers) && servers.length > 0) {
      _cachedIceServers = servers;
      _cacheTime = Date.now();
      LOG("ice", "Fetched dynamic ICE servers:", servers.length, "entries");
      return servers;
    }
  } catch (e) {
    LOG("ice", "Failed to fetch TURN credentials, using STUN fallback:", e);
  }
  return FALLBACK_ICE_SERVERS;
}

function LOG(tag: string, ...args: unknown[]) {
  console.log(`[WebRTC:${tag}]`, ...args);
}

// ─────────────────────────────────────────────────────────────────────────────

export interface UseWebRTCMeetingOptions {
  meetingId: string;
  /** Optional; falls back to getAuthUserId() or anonymous id */
  userId?: string;
  /** Optional; falls back to "Guest" */
  username?: string;
}

export interface UseWebRTCMeetingResult {
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  hasRemoteStream: boolean;
  /** Per-peer streams: socketId → MediaStream (one entry per connected peer). */
  perPeerStreams: Map<string, MediaStream>;
  mediaError: string | null;
  autoplayBlocked: boolean;
  localVideoRef: React.RefObject<HTMLVideoElement | null>;
  remoteVideoRef: React.RefObject<HTMLVideoElement | null>;
  socketRef: React.MutableRefObject<Socket | null>;
  leave: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  unlockAutoplay: () => void;
  muted: boolean;
  cameraOff: boolean;
  remoteMuted: boolean;
  /** true while auto-retrying a reconnect after a transient room-full */
  roomFullRetrying: boolean;
  /** true when the room is permanently full (all retries exhausted) */
  roomFull: boolean;
  /** Socket connected (for debugging tunnel/signaling issues) */
  socketConnected: boolean;
  /** ICE connection state (for debugging video not showing) */
  iceConnectionState: RTCIceConnectionState | null;
}

// ─────────────────────────────────────────────────────────────────────────────

async function createRTCPeerConnection(): Promise<RTCPeerConnection> {
  const iceServers = await fetchIceServers();
  return new RTCPeerConnection({
    iceServers,
    iceTransportPolicy: "all",
    bundlePolicy: "max-bundle",
    rtcpMuxPolicy: "require",
  });
}

/** Set srcObject only when it actually changes. Returns play() promise. */
function attachStream(el: HTMLVideoElement, stream: MediaStream): Promise<void> {
  if (el.srcObject !== stream) {
    el.srcObject = stream;
  }
  // Start muted — ALL browsers allow muted autoplay unconditionally.
  // After play() resolves, unmute so remote audio is audible.
  el.muted = true;
  el.volume = 0;
  return el.play()
    .then(() => {
      el.muted = false;
      el.volume = 1;
    })
    .catch((e: Error) => {
      LOG("autoplay", "blocked —", e.message);
      // Re-throw so callers can set autoplayBlocked=true
      throw e;
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// Opus SDP munging — apply voice-optimised params so audio doesn't crackle.
//   usedtx=0       — DTX OFF: prevents jitter-buffer starvation / crackle
//   useinbandfec=1 — In-band FEC ON: recovers lost packets
//   maxaveragebitrate=128000 — 128 kbps (sweet spot for voice)
// Applied after createOffer/createAnswer; works in all browsers.
// ─────────────────────────────────────────────────────────────────────────────

function patchOpusInSDP(sdp: string): string {
  const opusPayloadTypes: number[] = [];
  const lines = sdp.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^a=rtpmap:(\d+)\s+opus\//i);
    if (m) opusPayloadTypes.push(parseInt(m[1], 10));
  }
  if (opusPayloadTypes.length === 0) return sdp;

  const OPUS_FMTP_OVERRIDES = "usedtx=0;useinbandfec=1;maxaveragebitrate=128000";
  const out = lines.map((line) => {
    const fmtpMatch = line.match(/^a=fmtp:(\d+)\s+(.+)$/);
    if (!fmtpMatch) return line;
    const pt = parseInt(fmtpMatch[1], 10);
    if (!opusPayloadTypes.includes(pt)) return line;
    let rest = fmtpMatch[2];
    rest = rest.replace(/usedtx=\d+/gi, "usedtx=0");
    rest = rest.replace(/useinbandfec=\d+/gi, "useinbandfec=1");
    rest = rest.replace(/maxaveragebitrate=\d+/gi, "maxaveragebitrate=128000");
    if (!/usedtx=/i.test(rest)) rest += ";usedtx=0";
    if (!/useinbandfec=/i.test(rest)) rest += ";useinbandfec=1";
    if (!/maxaveragebitrate=/i.test(rest)) rest += ";maxaveragebitrate=128000";
    return `a=fmtp:${pt} ${rest}`;
  });
  LOG("codec", "Opus fmtp patched in SDP");
  return out.join("\r\n");
}

/** Prefer VP8 → H.264 → VP9 for video codec negotiation. */
function applyVideoCodecPreference(pc: RTCPeerConnection): void {
  if (typeof RTCRtpSender.getCapabilities !== "function") return;
  const caps = RTCRtpSender.getCapabilities("video");
  if (!caps) return;

  const vp8 = caps.codecs.filter((c) => c.mimeType.toLowerCase() === "video/vp8");
  const h264 = caps.codecs.filter((c) => c.mimeType.toLowerCase() === "video/h264");
  const vp9 = caps.codecs.filter((c) => c.mimeType.toLowerCase() === "video/vp9");
  const others = caps.codecs.filter(
    (c) => !["video/vp8", "video/h264", "video/vp9"].includes(c.mimeType.toLowerCase())
  );

  const videoTransceiver = pc.getTransceivers().find((t) => t.sender.track?.kind === "video");
  if (!videoTransceiver) return;
  try {
    videoTransceiver.setCodecPreferences([...vp8, ...h264, ...vp9, ...others] as RTCRtpCodec[]);
    LOG("codec", "VP8 codec preference applied");
  } catch (e) {
    LOG("codec", "setCodecPreferences (video) not supported:", e);
  }
}

// ─────────────────────────────────────────────────────────────────────────────

export function useWebRTCMeeting({ meetingId, userId: userIdProp, username: usernameProp }: UseWebRTCMeetingOptions): UseWebRTCMeetingResult {
  const roomId = meetingId;
  const effectiveUserIdRef = useRef<string | null>(null);
  const effectiveUsernameRef = useRef<string>("Guest");
  if (effectiveUserIdRef.current === null) {
    effectiveUserIdRef.current =
      (typeof userIdProp === "string" && userIdProp.trim()) ? userIdProp.trim()
      : (getAuthUserId() ?? `anon-${Date.now().toString(36)}`);
    effectiveUsernameRef.current =
      (typeof usernameProp === "string" && usernameProp.trim()) ? usernameProp.trim()
      : "Guest";
  }
  const effectiveUserId = effectiveUserIdRef.current;
  const effectiveUsername = effectiveUsernameRef.current;

  // ── Media (camera + mic) ──────────────────────────────────────────────────
  const { localStream, localStreamRef, localVideoRef, mediaError, applyVideoConstraints } =
    useMediaDevices();

  // ── Core refs ─────────────────────────────────────────────────────────────
  const socketRef = useRef<Socket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  /** Multi-peer: remoteSocketId → RTCPeerConnection (first peer also kept in pcRef for compat) */
  const pcMapRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const primaryRemoteIdRef = useRef<string | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const combinedRemoteStreamRef = useRef<MediaStream | null>(null);
  const trackToRemoteIdRef = useRef<Map<string, string>>(new Map());
  const pendingCandidates = useRef<RTCIceCandidateInit[]>([]);
  const pendingCandidatesMapRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const tracksAddedRef = useRef(false);
  const tracksAddedToRef = useRef<Set<RTCPeerConnection>>(new Set());
  const iceRestartingRef = useRef(false);
  const mutedRef = useRef(false);
  const cameraOffRef = useRef(false);
  const remoteMutedRef = useRef(false);
  /** Queue of inbound offers received before getUserMedia resolved (multi-peer safe). */
  const pendingInboundOffersRef = useRef<Array<{ offer: RTCSessionDescriptionInit; fromId: string; socket: Socket }>>([]);
  const pendingStartOfferSocket = useRef<Socket | null>(null);
  /** Queued outbound offer targets (start-offer-to + existing-participants) when stream not yet ready. */
  const pendingOutboundTargetsRef = useRef<string[]>([]);
  // ── Room-full reconnection refs ───────────────────────────────────────────
  const retryCountRef = useRef(0);
  const retryTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // ── ICE restart refs ─────────────────────────────────────────────────────
  const iceRestartCountRef = useRef(0);
  const iceRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // ── Fallback reconnection (lost offer recovery) ───────────────────────────
  /** Peer IDs we expect to receive offers from after joining a non-empty room. */
  const expectedPeersRef = useRef<Set<string>>(new Set());
  /** Timer that fires after join to retry any unconnected expected peers. */
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── State ─────────────────────────────────────────────────────────────────
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [hasRemoteStream, setHasRemoteStream] = useState(false);
  /** Per-peer streams: socketId → MediaStream (updated on every track add/remove). */
  const perPeerStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const [perPeerStreams, setPerPeerStreams] = useState<Map<string, MediaStream>>(new Map());
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [remoteMuted, setRemoteMuted] = useState(false);
  const [roomFull, setRoomFull] = useState(false);
  const [roomFullRetrying, setRoomFullRetrying] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [iceConnectionState, setIceConnectionState] = useState<RTCIceConnectionState | null>(null);

  // ── Pre-fetch ICE servers so they're cached before the first PC is created ──
  useEffect(() => { fetchIceServers(); }, []);

  // ── Adaptive bitrate ──────────────────────────────────────────────────────
  useAdaptiveBitrate({
    peerConnectionRef: pcRef,
    applyVideoConstraints,
    enabled: !cameraOff,
    onQualityChange: (level, kbps) => LOG("ABR", `→ ${level} @ ${kbps} kbps`),
  });

  // ─────────────────────────────────────────────────────────────────────────
  // PC helpers — stable functions that read refs, never capture stale state
  // ─────────────────────────────────────────────────────────────────────────

  /** Add local tracks to this PC (once per PC; supports multiple PCs for mesh). */
  function addLocalTracks(pc: RTCPeerConnection, stream: MediaStream) {
    if (tracksAddedToRef.current.has(pc)) return;
    stream.getTracks().forEach((track) => {
      pc.addTrack(track, stream);
      LOG("addTrack", track.kind, { id: track.id, enabled: track.enabled });
    });
    tracksAddedToRef.current.add(pc);
    tracksAddedRef.current = true;
    applyVideoCodecPreference(pc);
  }

  /** Wire up pc.ontrack → per-peer stream + legacy combined stream. */
  function wireOnTrack(pc: RTCPeerConnection, remoteSocketId: string) {
    pc.ontrack = (evt: RTCTrackEvent) => {
      if (evt.track.kind === "audio" && evt.receiver && "playoutDelayHint" in evt.receiver) {
        (evt.receiver as RTCRtpReceiver & { playoutDelayHint?: number }).playoutDelayHint = 0.1;
      }

      // ── Per-peer stream (one MediaStream per remote participant) ─────────────
      let peerStream = perPeerStreamsRef.current.get(remoteSocketId);
      if (!peerStream) {
        peerStream = new MediaStream();
        perPeerStreamsRef.current.set(remoteSocketId, peerStream);
      }
      if (!peerStream.getTrackById(evt.track.id)) {
        peerStream.addTrack(evt.track);
        setPerPeerStreams(new Map(perPeerStreamsRef.current));
      }

      // ── Legacy combined stream (kept for unlockAutoplay / backward compat) ───
      let combined = combinedRemoteStreamRef.current;
      if (!combined) {
        combined = new MediaStream();
        combinedRemoteStreamRef.current = combined;
        remoteStreamRef.current = combined;
      }
      if (!combined.getTrackById(evt.track.id)) {
        trackToRemoteIdRef.current.set(evt.track.id, remoteSocketId);
        combined.addTrack(evt.track);
        setRemoteStream(combined);
        setHasRemoteStream(true);
      }
    };
  }


  /** Wire ICE candidate sending; targetSocketId required for multi-peer. */
  function wireICE(pc: RTCPeerConnection, socket: Socket, targetSocketId?: string | null) {
    pc.onicecandidate = (evt: RTCPeerConnectionIceEvent) => {
      if (!evt.candidate) return;
      const payload: { roomId: string; candidate: RTCIceCandidateInit; targetSocketId?: string } = { roomId, candidate: evt.candidate.toJSON() };
      if (targetSocketId) payload.targetSocketId = targetSocketId;
      socket.emit("ice-candidate", payload);
    };

    pc.onicegatheringstatechange = () => {
      console.log("[WebRTC] ICE gathering state:", pc.iceGatheringState);
      LOG("iceGather", pc.iceGatheringState);
    };

    pc.oniceconnectionstatechange = () => {
      setIceConnectionState(pc.iceConnectionState);
      console.log("[WebRTC] ICE state:", pc.iceConnectionState);
      LOG("iceState", pc.iceConnectionState);

      if (pc.iceConnectionState === "checking") {
        LOG("ice", "checking candidates — TURN relay should kick in shortly");
      }
      if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") {
        LOG("ice", "✅ connected — media should be flowing");
        clearIceRestartGuard();
        iceRestartCountRef.current = 0;
      }
      if (pc.iceConnectionState === "failed") {
        LOG("ice", "❌ failed — attempting ICE restart");
        attemptIceRestart(pc);
      }
      if (pc.iceConnectionState === "disconnected") {
        LOG("ice", "⚠️ disconnected — waiting for auto-recovery");
      }
    };
  }

  /** Wire connection state → apply bitrates on connect, restart on fail. */
  function wireConnectionState(pc: RTCPeerConnection) {
    pc.onconnectionstatechange = () => {
      console.log("[WebRTC] Peer state:", pc.connectionState);
      LOG("connState", pc.connectionState);
      if (pc.connectionState === "connected") {
        applyBitrates(pc);
        clearIceRestartGuard();
        iceRestartCountRef.current = 0;
      }
      if (pc.connectionState === "failed") {
        attemptIceRestart(pc);
      }
    };
  }

  /**
   * Clear the ICE restart guard and cancel the safety-valve timeout.
   * Call when the connection recovers (state === "connected").
   */
  function clearIceRestartGuard() {
    iceRestartingRef.current = false;
    if (iceRestartTimerRef.current) {
      clearTimeout(iceRestartTimerRef.current);
      iceRestartTimerRef.current = null;
    }
  }

  /**
   * Attempt a single ICE restart, guarded against rapid re-entry.
   *
   * ── Why the old try/finally pattern was broken ──────────────────────────────
   * pc.restartIce() returns synchronously after *scheduling* an async
   * renegotiation cycle (negotiationneeded → createOffer → ICE gather).
   * The old finally block reset iceRestartingRef.current to false before any
   * of that work happened, so rapid "failed" events triggered duplicate
   * restarts within the same microsecond.
   *
   * ── What we do instead ──────────────────────────────────────────────────
   * • We set the guard and DON'T reset it synchronously.
   * • It resets only when ICE reaches "connected" (clearIceRestartGuard).
   * • A 10-second timer acts as a safety valve: if the connection never
   *   recovers, we clear the guard so the next failure event can retry.
   * • A MAX_ICE_RESTARTS cap prevents infinite retry loops.
   */
  function attemptIceRestart(pc: RTCPeerConnection) {
    const MAX_ICE_RESTARTS = 3;

    if (iceRestartingRef.current) {
      LOG("iceRestart", "guard active — skipping duplicate restart");
      return;
    }
    if (iceRestartCountRef.current >= MAX_ICE_RESTARTS) {
      LOG("iceRestart", `giving up after ${MAX_ICE_RESTARTS} attempts`);
      return;
    }

    iceRestartingRef.current = true;   // set guard BEFORE calling restartIce()
    iceRestartCountRef.current += 1;
    LOG("iceRestart", `attempt ${iceRestartCountRef.current}/${MAX_ICE_RESTARTS}`);

    // Safety-valve: if the connection never reaches "connected", clear the guard
    // after 10 seconds so the next failure event can trigger another attempt.
    if (iceRestartTimerRef.current) clearTimeout(iceRestartTimerRef.current);
    iceRestartTimerRef.current = setTimeout(() => {
      LOG("iceRestart", "safety-valve timeout — clearing guard");
      iceRestartingRef.current = false;
      iceRestartTimerRef.current = null;
    }, 10_000);

    try {
      pc.restartIce();
      // Note: do NOT reset iceRestartingRef.current here.
      // The guard persists until clearIceRestartGuard() is called from
      // oniceconnectionstatechange/onconnectionstatechange ("connected") or
      // the 10-second timer fires.
    } catch (e) {
      LOG("iceRestart", "restartIce() threw:", e);
      // If restartIce() itself throws, clean up immediately.
      clearIceRestartGuard();
    }
  }

  /**
   * Apply full audio + video bitrate parameters post-negotiation.
   *
   * Audio:  priority=high, maxBitrate=128 kbps, minBitrate=32 kbps (floor).
   * Video:  maxBitrate=2.5 Mbps, degradationPreference=maintain-resolution,
   *         scalabilityMode=L1T3 (Chrome 117+ SVC — ignored elsewhere).
   *
   * Must be called AFTER connectionState=="connected" so encodings are populated.
   */
  function applyBitrates(pc: RTCPeerConnection) {
    pc.getSenders().forEach((sender) => {
      if (!sender.track) return;
      const params = sender.getParameters();
      if (!params.encodings?.length) return;

      if (sender.track.kind === "audio") {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const enc = params.encodings[0] as RTCRtpEncodingParameters & Record<string, unknown>;
        enc.priority = "high";
        enc.networkPriority = "high";
        enc.maxBitrate = 128_000;
        // Floor: keeps Opus above 32 kbps even under heavy congestion
        enc.minBitrate = 32_000;
      }

      if (sender.track.kind === "video") {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const enc = params.encodings[0] as RTCRtpEncodingParameters & Record<string, unknown>;
        enc.maxBitrate = 2_500_000;
        enc.maxFramerate = 30;
        // Under congestion: drop framerate, never resolution
        enc.degradationPreference = "maintain-resolution";
        try { enc.scalabilityMode = "L1T3"; } catch { /* SVC not supported — ignore */ }
      }

      sender.setParameters(params).catch(() => {/* ignore pre-negotiation errors */ });
    });
    LOG("bitrates", "full bitrate + priority parameters applied");
  }

  function getPCForRemote(remoteSocketId: string): RTCPeerConnection | null {
    const inMap = pcMapRef.current.get(remoteSocketId);
    if (inMap) return inMap;
    if (primaryRemoteIdRef.current === remoteSocketId) return pcRef.current;
    return null;
  }

  /**
   * Get or create RTCPeerConnection for a specific remote peer (multi-peer mesh).
   */
  async function getOrCreatePCFor(socket: Socket, remoteSocketId: string): Promise<RTCPeerConnection> {
    const existing = getPCForRemote(remoteSocketId);
    if (existing) return existing;

    const pc = await createRTCPeerConnection();
    if (getPCForRemote(remoteSocketId)) { pc.close(); return getPCForRemote(remoteSocketId)!; }

    const wasEmpty = pcMapRef.current.size === 0;
    pcMapRef.current.set(remoteSocketId, pc);
    if (wasEmpty) {
      pcRef.current = pc;
      primaryRemoteIdRef.current = remoteSocketId;
    }
    LOG("pc", "RTCPeerConnection created for", remoteSocketId);

    wireOnTrack(pc, remoteSocketId);
    wireICE(pc, socket, remoteSocketId);
    wireConnectionState(pc);

    const stream = localStreamRef.current;
    if (stream) addLocalTracks(pc, stream);

    return pc;
  }

  async function getOrCreatePC(socket: Socket, targetId: string): Promise<RTCPeerConnection> {
    return getOrCreatePCFor(socket, targetId);
  }

  /** Drain queued ICE candidates for a peer (after setRemoteDescription). */
  async function drainCandidates(remoteSocketId: string) {
    const pc = getPCForRemote(remoteSocketId);
    if (!pc || !pc.remoteDescription) return;
    const queue = (pendingCandidatesMapRef.current.get(remoteSocketId) ?? []).splice(0);
    pendingCandidatesMapRef.current.delete(remoteSocketId);
    for (const c of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(c));
        LOG("ice", "drained queued candidate for", remoteSocketId);
      } catch (e) {
        LOG("ice", "drain error", e);
      }
    }
  }

  /** Full teardown of all PCs and remote stream state. */
  function destroyPC() {
    [pcRef.current, ...pcMapRef.current.values()].forEach((pc) => {
      if (pc) {
        pc.ontrack = null;
        pc.onicecandidate = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.onnegotiationneeded = null;
        pc.close();
      }
    });
    pcRef.current = null;
    primaryRemoteIdRef.current = null;
    pcMapRef.current.clear();
    setIceConnectionState(null);
    tracksAddedRef.current = false;
    tracksAddedToRef.current.clear();
    pendingCandidates.current = [];
    pendingCandidatesMapRef.current.clear();
    pendingInboundOffersRef.current = [];
    expectedPeersRef.current.clear();
    if (fallbackTimerRef.current) { clearTimeout(fallbackTimerRef.current); fallbackTimerRef.current = null; }
    trackToRemoteIdRef.current.clear();
    combinedRemoteStreamRef.current = null;
    remoteStreamRef.current = null;
    perPeerStreamsRef.current.clear();
    setPerPeerStreams(new Map());
    setHasRemoteStream(false);
    setRemoteStream(null);
    setAutoplayBlocked(false);
    const el = remoteVideoRef.current;
    if (el) el.srcObject = null;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Effect: fires whenever localStream becomes non-null.
  // Handles ALL timing races between getUserMedia and signaling:
  //   (a) HOST: start-offer arrived before stream — create offer now
  //   (b) GUEST: offer arrived before stream — process it now
  //   (c) PC existed but tracks not yet added — add them now
  // ─────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const stream = localStream;
    if (!stream) return;

    // (c) add tracks to any PC created before media arrived
    [pcRef.current, ...pcMapRef.current.values()].forEach((pc) => {
      if (pc && !tracksAddedToRef.current.has(pc)) {
        addLocalTracks(pc, stream);
        LOG("media", "late tracks added to existing PC");
      }
    });

    // (a) OUTBOUND OFFER PATH — start-offer-to / existing-participants arrived
    //     before getUserMedia finished. Process ALL queued targets now.
    const queuedOutboundSocket = pendingStartOfferSocket.current;
    // Deduplicate — same target can be queued twice if a reoffer fires while
    // getUserMedia is still pending, causing duplicate concurrent offers and
    // the "m-line order" InvalidAccessError on setLocalDescription.
    const queuedOutboundTargets = [...new Set(pendingOutboundTargetsRef.current.splice(0))];
    if (queuedOutboundSocket && queuedOutboundTargets.length > 0) {
      pendingStartOfferSocket.current = null;
      LOG("media", `processing ${queuedOutboundTargets.length} queued outbound offer(s) — stream now ready`);
      const socket = queuedOutboundSocket;
      for (const targetSocketId of queuedOutboundTargets) {
        (async () => {
          const pc = await getOrCreatePC(socket, targetSocketId);
          addLocalTracks(pc, stream);
          if (pc.localDescription) return;
          try {
            const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
            const patchedSdp = patchOpusInSDP(offer.sdp ?? "");
            await pc.setLocalDescription({ type: offer.type, sdp: patchedSdp });
            socket.emit("offer", { roomId, offer: { type: offer.type, sdp: patchedSdp }, targetSocketId });
            LOG("signaling", "offer sent — queued outbound path ✅", targetSocketId);
          } catch (err) {
            console.error("[WebRTC] queued outbound offer error:", err);
          }
        })();
      }
    }

    // (b) GUEST PATH — process ALL inbound offers queued while getUserMedia was pending.
    // Previously a single-slot ref caused the first offer to be overwritten when a 3rd
    // peer joined (both existing peers send offers simultaneously → only last survived).
    const queuedInbound = pendingInboundOffersRef.current.splice(0);
    if (queuedInbound.length === 0) return;
    LOG("media", `processing ${queuedInbound.length} queued inbound offer(s) — stream now ready`);

    for (const { offer, fromId, socket } of queuedInbound) {
      (async () => {
        const pc = await getOrCreatePC(socket, fromId);
        addLocalTracks(pc, stream);
        if (pc.remoteDescription) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(offer));
          await drainCandidates(fromId);
          const answer = await pc.createAnswer();
          const patchedSdp = patchOpusInSDP(answer.sdp ?? "");
          await pc.setLocalDescription({ type: answer.type, sdp: patchedSdp });
          socket.emit("answer", { roomId, answer: { type: answer.type, sdp: patchedSdp }, targetSocketId: fromId });
          LOG("signaling", "answer sent — queued inbound path ✅", fromId);
        } catch (err) {
          console.error("[WebRTC] queued inbound offer error:", err);
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localStream]);

  // ─────────────────────────────────────────────────────────────────────────
  // Effect: Socket lifecycle + signaling
  // ─────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!meetingId) return;

    // Always destroy previous connection before creating new one
    destroyPC();
    if (socketRef.current) {
      socketRef.current.removeAllListeners();
      socketRef.current.disconnect();
      socketRef.current = null;
    }

    const socket = io(SOCKET_URL, {
      // IMPORTANT: Cloudflare Quick Tunnels (and many proxies) do NOT support
      // WebSocket upgrades — they terminate the HTTP tunnel at the edge.
      // Using websocket-first causes a silent connection failure that means
      // no signaling events (offer/answer/ICE) ever arrive → video never connects.
      // Polling works reliably through ALL proxy/tunnel layers.
      transports: ["polling"],
      path: "/socket.io",
      timeout: 20_000,
      reconnectionAttempts: 10,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 5_000,
    });
    socketRef.current = socket;

    // ── connect ─────────────────────────────────────────────────────────────
    // JOIN THE ROOM IMMEDIATELY on connect — do NOT wait for media.
    socket.on("connect", () => {
      setSocketConnected(true);
      LOG("socket", "connected", socket.id);
      socket.emit("join-room", { meetingId: roomId, userId: effectiveUserId, username: effectiveUsername });
      LOG("signaling", "join-room emitted", { roomId, userId: effectiveUserId, username: effectiveUsername });
    });

    socket.on("disconnect", (reason) => {
      setSocketConnected(false);
      LOG("socket", "disconnected", reason);
    });

    socket.on("role", () => {
      // Successfully joined — reset retry state
      retryCountRef.current = 0;
      setRoomFull(false);
      setRoomFullRetrying(false);
    });

    // ── room-full (emitted when the room is at capacity) ─────────────────────
    // retry:true  → a peer just left; race window — try again in retryAfterMs.
    // retry:false → room is genuinely occupied; show permanent error.
    const MAX_RETRIES = 3;
    socket.on("room-full", ({ retry, retryAfterMs }: { roomId: string; retry: boolean; retryAfterMs: number }) => {
      LOG("signaling", "room-full", { retry, retryAfterMs, attempt: retryCountRef.current });

      if (retry && retryAfterMs > 0 && retryCountRef.current < MAX_RETRIES) {
        retryCountRef.current += 1;
        setRoomFullRetrying(true);
        setRoomFull(false);

        retryTimeoutRef.current = setTimeout(() => {
          retryTimeoutRef.current = null;
          setRoomFullRetrying(false);
          socket.emit("join-room", { meetingId: roomId, userId: effectiveUserId, username: effectiveUsername });
          LOG("signaling", `join-room retry #${retryCountRef.current}`);
        }, retryAfterMs);
      } else {
        // All retries exhausted or server says the room is genuinely full
        retryCountRef.current = 0;
        setRoomFullRetrying(false);
        setRoomFull(true);
        LOG("signaling", "room permanently full — showing error");
      }
    });

    // ── start-offer-to (server asks this peer to make an offer to a specific target) ──

    // ── offer (receive from a peer; fromSocketId identifies who sent it) ──────
    socket.on("offer", async ({ offer, fromSocketId }: { offer?: RTCSessionDescriptionInit; fromSocketId?: string }) => {
      if (!offer || !fromSocketId) return;
      LOG("signaling", "offer received from", fromSocketId);

      const stream = localStreamRef.current;
      if (!stream) {
        // Queue — do NOT overwrite. Multiple offers can arrive before getUserMedia resolves
        // (e.g. when a 3rd peer joins: both existing peers send offers simultaneously).
        pendingInboundOffersRef.current.push({ offer, fromId: fromSocketId, socket });
        return;
      }

      const pc = await getOrCreatePC(socket, fromSocketId);
      addLocalTracks(pc, stream);

      if (pc.remoteDescription) return;

      try {
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        await drainCandidates(fromSocketId);

        const answer = await pc.createAnswer();
        const patchedSdp = patchOpusInSDP(answer.sdp ?? "");
        await pc.setLocalDescription({ type: answer.type, sdp: patchedSdp });
        socket.emit("answer", { roomId, answer: { type: answer.type, sdp: patchedSdp }, targetSocketId: fromSocketId });
        LOG("signaling", "answer sent to", fromSocketId);
      } catch (err) {
        console.error("[WebRTC] offer handler error:", err);
      }
    });

    // ── existing-participants ────────────────────────────────────────────────
    // Received by the new joiner immediately after joining a non-empty room.
    // Primary path: existing peers send offers to us (start-offer-to).
    // This handler records who we expect, then arms a fallback timer that
    // fires at 5s + 10s to request re-offers for any peer whose offer was lost.
    socket.on("existing-participants", ({ socketIds }: { socketIds?: string[] }) => {
      if (!Array.isArray(socketIds) || socketIds.length === 0) return;
      LOG("signaling", "existing-participants — expecting offers from:", socketIds);

      socketIds.forEach((id) => expectedPeersRef.current.add(id));

      function scheduleReofferCheck(delayMs: number, attempt: number) {
        if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = setTimeout(() => {
          fallbackTimerRef.current = null;
          const unconnected = [...expectedPeersRef.current].filter(
            (id) => !perPeerStreamsRef.current.has(id)
          );
          if (unconnected.length === 0) return;
          LOG("signaling", `fallback attempt ${attempt}: requesting reoffer from ${unconnected.length} peer(s)`, unconnected);
          unconnected.forEach((fromSocketId) => {
            socket.emit("request-reoffer", { fromSocketId });
          });
          // Schedule one more check for persistent failures
          if (attempt < 3) scheduleReofferCheck(8_000, attempt + 1);
        }, delayMs);
      }

      // 12 s first attempt: ICE with TURN relay can take up to 10 s.
      // Firing at 5 s incorrectly triggers reoffers during normal ICE setup.
      scheduleReofferCheck(12_000, 1);
    });

    socket.on("start-offer-to", async ({ targetSocketId }: { targetSocketId?: string }) => {
      if (!targetSocketId) return;
      LOG("signaling", "start-offer-to", targetSocketId);
      const stream = localStreamRef.current;
      if (!stream) {
        pendingStartOfferSocket.current = socket;
        pendingOutboundTargetsRef.current.push(targetSocketId);
        return;
      }

      // If an existing PC for this peer is in a terminal state, close and replace it
      // so the reoffer creates a fresh connection instead of being silently dropped.
      const stale = getPCForRemote(targetSocketId);
      const staleState = stale?.connectionState ?? stale?.iceConnectionState;
      // Replace PC only when the answer was truly never received:
      //   localDescription set (we sent an offer) + remoteDescription null (no answer arrived).
      // Do NOT check connectionState === "new" — that fires while ICE is still establishing
      // normally (ICE with TURN takes 2-8 s), causing a premature close that breaks the
      // connection and triggers the "createAnswer in wrong state" crash.
      const answerLost = !!(stale?.localDescription && !stale?.remoteDescription);
      if (stale && (answerLost || staleState === "failed" || staleState === "closed" || staleState === "disconnected")) {
        LOG("signaling", "closing stale PC before reoffer", targetSocketId, staleState);
        stale.close();
        pcMapRef.current.delete(targetSocketId);
        if (primaryRemoteIdRef.current === targetSocketId) {
          pcRef.current = [...pcMapRef.current.values()][0] ?? null;
          primaryRemoteIdRef.current = [...pcMapRef.current.keys()][0] ?? null;
        }
        tracksAddedToRef.current.delete(stale);
      }

      try {
        const pc = await getOrCreatePC(socket, targetSocketId);
        addLocalTracks(pc, stream);
        // Skip if this PC already sent an offer — stale/failed PCs are replaced above
        if (pc.localDescription) return;
        const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
        const patchedSdp = patchOpusInSDP(offer.sdp ?? "");
        await pc.setLocalDescription({ type: offer.type, sdp: patchedSdp });
        socket.emit("offer", { roomId, offer: { type: offer.type, sdp: patchedSdp }, targetSocketId });
        LOG("signaling", "offer sent to", targetSocketId);
      } catch (err) {
        console.error("[WebRTC] start-offer-to error:", err);
      }
    });

    // ── answer (receive from a peer; fromSocketId identifies who sent it) ─────
    socket.on("answer", async ({ answer, fromSocketId }: { answer?: RTCSessionDescriptionInit; fromSocketId?: string }) => {
      if (!answer || !fromSocketId) return;
      LOG("signaling", "answer received from", fromSocketId);

      const pc = getPCForRemote(fromSocketId);
      if (!pc) return;
      if (pc.remoteDescription) return;

      try {
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
        await drainCandidates(fromSocketId);
        applyBitrates(pc);
        LOG("signaling", "remote description set from answer ✅");
      } catch (err) {
        console.error("[WebRTC] answer handler error:", err);
      }
    });

    // ── ICE candidates (fromSocketId identifies which peer) ───────────────────
    socket.on("ice-candidate", async ({ candidate, fromSocketId }: { candidate?: RTCIceCandidateInit; fromSocketId?: string }) => {
      if (!candidate || !fromSocketId) return;
      const pc = getPCForRemote(fromSocketId);
      if (!pc) {
        if (!pendingCandidatesMapRef.current.has(fromSocketId)) pendingCandidatesMapRef.current.set(fromSocketId, []);
        pendingCandidatesMapRef.current.get(fromSocketId)!.push(candidate);
        return;
      }
      if (!pc.remoteDescription) {
        if (!pendingCandidatesMapRef.current.has(fromSocketId)) pendingCandidatesMapRef.current.set(fromSocketId, []);
        pendingCandidatesMapRef.current.get(fromSocketId)!.push(candidate);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
        LOG("ice", "candidate added for", fromSocketId);
      } catch (err) {
        console.error("[WebRTC] addIceCandidate error:", err);
      }
    });

    socket.on("peer-left", ({ socketId: leftSocketId }: { socketId?: string }) => {
      if (!leftSocketId) return;
      const pc = getPCForRemote(leftSocketId);
      if (pc) {
        pc.close();
        pcMapRef.current.delete(leftSocketId);
        if (primaryRemoteIdRef.current === leftSocketId) {
          pcRef.current = [...pcMapRef.current.values()][0] ?? null;
          primaryRemoteIdRef.current = [...pcMapRef.current.keys()][0] ?? null;
        }

        // Remove per-peer stream
        perPeerStreamsRef.current.delete(leftSocketId);
        setPerPeerStreams(new Map(perPeerStreamsRef.current));

        // Remove from combined stream
        const combined = combinedRemoteStreamRef.current;
        if (combined) {
          [...trackToRemoteIdRef.current.entries()].forEach(([trackId, sid]) => {
            if (sid === leftSocketId) {
              const t = combined.getTrackById(trackId);
              if (t) combined.removeTrack(t);
              trackToRemoteIdRef.current.delete(trackId);
            }
          });
          if (combined.getTracks().length === 0) {
            combinedRemoteStreamRef.current = null;
            remoteStreamRef.current = null;
            setHasRemoteStream(false);
            setRemoteStream(null);
          } else {
            setRemoteStream(combined);
          }
        }
        LOG("signaling", "peer left, closed PC for", leftSocketId);
      }
    });

    socket.on("peer-disconnected", () => {
      if (pcMapRef.current.size === 0) {
        LOG("signaling", "last peer left — tearing down");
        destroyPC();
        remoteMutedRef.current = false;
        setRemoteMuted(false);
      }
    });

    // ── peer mic status ──────────────────────────────────────────────────────
    socket.on("peer-mic-status", ({ muted: peerMuted }: { muted: boolean }) => {
      if (typeof peerMuted !== "boolean") return;
      remoteMutedRef.current = peerMuted;
      setRemoteMuted(peerMuted);
    });

    return () => {
      if (retryTimeoutRef.current) { clearTimeout(retryTimeoutRef.current); retryTimeoutRef.current = null; }
      if (iceRestartTimerRef.current) { clearTimeout(iceRestartTimerRef.current); iceRestartTimerRef.current = null; }
      if (fallbackTimerRef.current) { clearTimeout(fallbackTimerRef.current); fallbackTimerRef.current = null; }
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
      destroyPC();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  // ── Sync remote video element when stream arrives or ref mounts ─────────────
  // Remote <video> is always mounted when there are other participants, so ref
  // is set; we attach stream when it becomes available (or retry after mount).
  useEffect(() => {
    const stream = remoteStreamRef.current;
    if (!hasRemoteStream || !stream) return;

    function attach() {
      const el = remoteVideoRef.current;
      if (!el || el.srcObject === stream) return;
      attachStream(el, stream)
        .then(() => setAutoplayBlocked(false))
        .catch(() => setAutoplayBlocked(true));
    }

    attach();
    const t = setTimeout(attach, 100);
    return () => clearTimeout(t);
  }, [hasRemoteStream, remoteStream]);

  // ─────────────────────────────────────────────────────────────────────────
  // Controls
  // ─────────────────────────────────────────────────────────────────────────

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;

    // Disable on local stream
    localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    [pcRef.current, ...pcMapRef.current.values()].forEach((pc) => {
      pc?.getSenders()
        .filter((s) => s.track?.kind === "audio")
        .forEach((s) => { if (s.track) s.track.enabled = !next; });
    });

    setMuted(next);
    const sock = socketRef.current;
    if (sock?.connected) sock.emit("mic-status", { roomId, muted: next });
    LOG("mute", next ? "🔇" : "🔊");
  }, [localStreamRef, roomId]);

  const toggleCamera = useCallback(() => {
    const next = !cameraOffRef.current;
    cameraOffRef.current = next;

    localStreamRef.current?.getVideoTracks().forEach((t) => { t.enabled = !next; });
    [pcRef.current, ...pcMapRef.current.values()].forEach((pc) => {
      pc?.getSenders()
        .filter((s) => s.track?.kind === "video")
        .forEach((s) => { if (s.track) s.track.enabled = !next; });
    });

    setCameraOff(next);
    LOG("camera", next ? "📷 off" : "📷 on");
  }, [localStreamRef]);

  const unlockAutoplay = useCallback(() => {
    const el = remoteVideoRef.current;
    const stream = remoteStreamRef.current;
    if (!el || !stream) return;
    attachStream(el, stream).then(() => setAutoplayBlocked(false));
  }, []);

  const leave = useCallback(() => {
    if (retryTimeoutRef.current) { clearTimeout(retryTimeoutRef.current); retryTimeoutRef.current = null; }
    if (iceRestartTimerRef.current) { clearTimeout(iceRestartTimerRef.current); iceRestartTimerRef.current = null; }
    if (fallbackTimerRef.current) { clearTimeout(fallbackTimerRef.current); fallbackTimerRef.current = null; }
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    const lvEl = localVideoRef.current;
    if (lvEl) lvEl.srcObject = null;

    const sock = socketRef.current;
    if (sock) { sock.removeAllListeners(); sock.disconnect(); socketRef.current = null; }

    destroyPC();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localStreamRef, localVideoRef]);

  return {
    localStream,
    remoteStream,
    hasRemoteStream,
    perPeerStreams,
    mediaError,
    autoplayBlocked,
    localVideoRef,
    remoteVideoRef,
    socketRef,
    leave,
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
  };
}
