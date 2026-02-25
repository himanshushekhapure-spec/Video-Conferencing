"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { io, type Socket } from "socket.io-client";

const SOCKET_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  {
    urls: "turn:free.expressturn.com:3478",
    username: "000000002087350674",
    credential: "Qcf3JjivFC/z+zFOG8dO2NG+kcM=",
  },
  {
    urls: "turns:free.expressturn.com:5349",
    username: "000000002087350674",
    credential: "Qcf3JjivFC/z+zFOG8dO2NG+kcM=",
  },
];

const LOG = (tag: string, ...args: unknown[]) => {
  console.log(`[Meeting:${tag}]`, ...args);
};

export interface UseWebRTCMeetingOptions {
  meetingId: string;
}

export interface UseWebRTCMeetingResult {
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  hasRemoteStream: boolean;
  mediaError: string | null;
  localVideoRef: React.RefObject<HTMLVideoElement | null>;
  remoteVideoRef: React.RefObject<HTMLVideoElement | null>;
  leave: () => void;
  toggleMute: () => void;
  muted: boolean;
}

function closePeerConnection(
  peerConnectionRef: React.MutableRefObject<RTCPeerConnection | null>,
  remoteVideoRef: React.RefObject<HTMLVideoElement | null>,
  pendingCandidatesRef: React.MutableRefObject<RTCIceCandidateInit[]>,
  tracksAddedRef: React.MutableRefObject<boolean>,
  remoteStreamSetRef: React.MutableRefObject<boolean>,
  setHasRemoteStream: (v: boolean) => void,
  setRemoteStream: (v: MediaStream | null) => void
) {
  const pc = peerConnectionRef.current;
  if (pc) {
    pc.close();
    peerConnectionRef.current = null;
  }
  pendingCandidatesRef.current = [];
  tracksAddedRef.current = false;
  remoteStreamSetRef.current = false;
  setHasRemoteStream(false);
  setRemoteStream(null);
  if (remoteVideoRef.current) {
    remoteVideoRef.current.srcObject = null;
  }
}

export function useWebRTCMeeting(
  options: UseWebRTCMeetingOptions
): UseWebRTCMeetingResult {
  const { meetingId } = options;
  const roomId = meetingId;

  const socketRef = useRef<Socket | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const tracksAddedRef = useRef(false);
  const iceRestartInProgressRef = useRef(false);
  const remoteStreamSetRef = useRef(false);
  const tryCreatePCRef = useRef<(() => void) | null>(null);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [hasRemoteStream, setHasRemoteStream] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  const resetRemoteAndPC = useCallback(() => {
    closePeerConnection(
      peerConnectionRef,
      remoteVideoRef,
      pendingCandidatesRef,
      tracksAddedRef,
      remoteStreamSetRef,
      setHasRemoteStream,
      setRemoteStream
    );
  }, []);

  useEffect(() => {
    if (localStreamRef.current) return;
    let stream: MediaStream | null = null;

    navigator.mediaDevices
      .getUserMedia({ video: true, audio: true })
      .then((s) => {
        stream = s;
        localStreamRef.current = s;
        setLocalStream(s);
        setMediaError(null);
        if (localVideoRef.current) localVideoRef.current.srcObject = s;
        LOG("media", "getUserMedia done", { tracks: s.getTracks().length });
        tryCreatePCRef.current?.();
      })
      .catch((err) => {
        console.error("[Meeting] getUserMedia error:", err);
        setMediaError(err?.message ?? "Could not access camera or microphone");
      });

    return () => {
      const toStop = localStreamRef.current ?? stream;
      toStop?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setLocalStream(null);
      if (localVideoRef.current) localVideoRef.current.srcObject = null;
    };
  }, []);

  useEffect(() => {
    if (!localStream || !localVideoRef.current) return;
    if (localVideoRef.current.srcObject !== localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (!meetingId) return;

    if (socketRef.current) {
      socketRef.current.off("connect");
      socketRef.current.off("role");
      socketRef.current.off("start-offer");
      socketRef.current.off("offer");
      socketRef.current.off("answer");
      socketRef.current.off("ice-candidate");
      socketRef.current.off("peer-disconnected");
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    resetRemoteAndPC();

    const socket = io(SOCKET_URL);
    socketRef.current = socket;

    async function drainPendingCandidates() {
      const pc = peerConnectionRef.current;
      if (!pc) return;
      const pending = pendingCandidatesRef.current;
      pendingCandidatesRef.current = [];
      for (const c of pending) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(c));
        } catch (e) {
          LOG("ice", "drain error", e);
        }
      }
    }

    function createPeerConnectionOnce(): void {
      if (peerConnectionRef.current) return;
      const stream = localStreamRef.current;
      if (!stream || !socketRef.current?.connected) return;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      peerConnectionRef.current = pc;

      if (!tracksAddedRef.current && stream.getTracks().length > 0) {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        tracksAddedRef.current = true;
        LOG("local tracks", "added once", { count: stream.getTracks().length });
      }

      pc.ontrack = (event: RTCTrackEvent) => {
        if (remoteStreamSetRef.current) return;
        const remoteStreamFromEvent =
          event.streams?.[0] ??
          (() => {
            const ms = new MediaStream();
            ms.addTrack(event.track);
            return ms;
          })();
        remoteStreamSetRef.current = true;
        setRemoteStream(remoteStreamFromEvent);
        setHasRemoteStream(true);
      };

      pc.onicecandidate = (event: RTCPeerConnectionIceEvent) => {
        if (!event.candidate) return;
        socket.emit("ice-candidate", { roomId, candidate: event.candidate.toJSON() });
      };

      pc.onconnectionstatechange = () => {
        LOG("connectionState", pc.connectionState);
        if (pc.connectionState !== "failed") return;
        if (iceRestartInProgressRef.current) return;
        iceRestartInProgressRef.current = true;
        try {
          pc.restartIce();
        } finally {
          iceRestartInProgressRef.current = false;
        }
      };

      pc.oniceconnectionstatechange = () => {
        LOG("iceConnectionState", pc.iceConnectionState);
        if (pc.iceConnectionState !== "failed") return;
        if (iceRestartInProgressRef.current) return;
        iceRestartInProgressRef.current = true;
        try {
          pc.restartIce();
        } finally {
          iceRestartInProgressRef.current = false;
        }
      };

      socket.emit("join-room", roomId);
      LOG("room", "Room joined", { roomId });
    }

    tryCreatePCRef.current = createPeerConnectionOnce;

    socket.off("connect");
    socket.on("connect", () => {
      createPeerConnectionOnce();
    });

    socket.off("role");
    socket.on("role", () => {});

    socket.off("peer-disconnected");
    socket.on("peer-disconnected", () => {
      LOG("signaling", "peer-disconnected, resetting PC and remote stream");
      resetRemoteAndPC();
    });

    socket.off("start-offer");
    socket.on("start-offer", async () => {
      createPeerConnectionOnce();
      const pc = peerConnectionRef.current;
      if (!pc) return;
      if (pc.localDescription) return;
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit("offer", { roomId, offer: { type: offer.type, sdp: offer.sdp } });
      } catch (err) {
        console.error("[Meeting] createOffer error:", err);
      }
    });

    socket.off("offer");
    socket.on("offer", async ({ offer }: { offer: RTCSessionDescriptionInit }) => {
      if (!offer) return;
      const pc = peerConnectionRef.current;
      if (!pc) return;
      if (pc.remoteDescription) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("answer", { roomId, answer: { type: answer.type, sdp: answer.sdp } });
        await drainPendingCandidates();
      } catch (err) {
        console.error("[Meeting] offer handler error:", err);
      }
    });

    socket.off("answer");
    socket.on("answer", async ({ answer }: { answer: RTCSessionDescriptionInit }) => {
      if (!answer) return;
      const pc = peerConnectionRef.current;
      if (!pc) return;
      if (pc.remoteDescription) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
        await drainPendingCandidates();
      } catch (err) {
        console.error("[Meeting] answer handler error:", err);
      }
    });

    socket.off("ice-candidate");
    socket.on("ice-candidate", async ({ candidate }: { candidate: RTCIceCandidateInit }) => {
      if (!candidate) return;
      const pc = peerConnectionRef.current;
      if (!pc) return;
      if (pc.remoteDescription == null) {
        pendingCandidatesRef.current.push(candidate);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.error("[Meeting] addIceCandidate error:", err);
      }
    });

    return () => {
      tryCreatePCRef.current = null;
      socket.off("connect");
      socket.off("role");
      socket.off("start-offer");
      socket.off("offer");
      socket.off("answer");
      socket.off("ice-candidate");
      socket.off("peer-disconnected");
      socket.disconnect();
      socketRef.current = null;
      resetRemoteAndPC();
    };
  }, [meetingId, resetRemoteAndPC]);

  useEffect(() => {
    if (!hasRemoteStream || !remoteStream) return;
    const el = remoteVideoRef.current;
    if (!el || el.srcObject === remoteStream) return;
    el.srcObject = remoteStream;
    el.muted = false;
    el.play().catch(() => {});
  }, [hasRemoteStream, remoteStream]);

  const leave = useCallback(() => {
    tryCreatePCRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    const sock = socketRef.current;
    if (sock) {
      sock.off("connect");
      sock.off("role");
      sock.off("start-offer");
      sock.off("offer");
      sock.off("answer");
      sock.off("ice-candidate");
      sock.off("peer-disconnected");
      sock.disconnect();
      socketRef.current = null;
    }
    closePeerConnection(
      peerConnectionRef,
      remoteVideoRef,
      pendingCandidatesRef,
      tracksAddedRef,
      remoteStreamSetRef,
      setHasRemoteStream,
      setRemoteStream
    );
  }, []);

  const toggleMute = useCallback(() => {
    const s = localStreamRef.current;
    if (!s) return;
    const next = !muted;
    s.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  }, [muted]);

  return {
    localStream,
    remoteStream,
    hasRemoteStream,
    mediaError,
    localVideoRef,
    remoteVideoRef,
    leave,
    toggleMute,
    muted,
  };
}
