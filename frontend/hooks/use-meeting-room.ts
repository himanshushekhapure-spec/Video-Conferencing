"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { io, type Socket } from "socket.io-client";

const SOCKET_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

/** STUN + TURN for stable connectivity across networks. */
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

export interface UseMeetingRoomOptions {
  roomId: string;
  localStream: MediaStream | null;
}

export interface UseMeetingRoomReturn {
  remoteVideoRef: React.RefObject<HTMLVideoElement | null>;
  hasRemoteStream: boolean;
  socketConnected: boolean;
  leave: () => void;
}

/**
 * Stable WebRTC meeting room: single RTCPeerConnection, STUN+TURN, no pending/drain,
 * ICE only after remoteDescription, createOffer() without iceRestart, restartIce on failure.
 */
export function useMeetingRoom({
  roomId,
  localStream,
}: UseMeetingRoomOptions): UseMeetingRoomReturn {
  const [hasRemoteStream, setHasRemoteStream] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);

  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const socketRef = useRef<Socket | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const remoteSocketIdRef = useRef<string | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const tracksAddedRef = useRef(false);

  const leave = useCallback(() => {
    setHasRemoteStream(false);
    remoteStreamRef.current = null;
    remoteSocketIdRef.current = null;
    tracksAddedRef.current = false;
    peerConnectionRef.current?.close();
    peerConnectionRef.current = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    const sock = socketRef.current;
    if (sock) {
      sock.off("connect");
      sock.off("disconnect");
      sock.off("user-connected");
      sock.off("offer");
      sock.off("answer");
      sock.off("ice-candidate");
      sock.disconnect();
      socketRef.current = null;
    }
    setSocketConnected(false);
  }, []);

  useEffect(() => {
    if (!roomId || !localStream) return;

    const stream = localStream;

    /** Create peer connection once; add tracks once; set all handlers. */
    function createPeerConnection(): RTCPeerConnection {
      if (peerConnectionRef.current) return peerConnectionRef.current;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      peerConnectionRef.current = pc;

      if (!tracksAddedRef.current && stream.getTracks().length > 0) {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        tracksAddedRef.current = true;
      }

      pc.ontrack = (event: RTCTrackEvent) => {
        const stream = event.streams?.[0];
        if (!stream) return;
        remoteStreamRef.current = stream;
        setHasRemoteStream(true);
        const el = remoteVideoRef.current;
        if (el) {
          el.srcObject = stream;
          el.muted = false;
          el.play().catch(() => {});
        }
      };

      pc.onicecandidate = (event: RTCPeerConnectionIceEvent) => {
        if (!event.candidate || !remoteSocketIdRef.current) return;
        socketRef.current?.emit("ice-candidate", {
          to: remoteSocketIdRef.current,
          candidate: event.candidate.toJSON(),
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed") {
          try {
            pc.restartIce();
          } catch {
            // ignore
          }
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === "failed") {
          try {
            pc.restartIce();
          } catch {
            // ignore
          }
        }
      };

      return pc;
    }

    const socket = io(SOCKET_URL);
    socketRef.current = socket;

    socket.off("connect");
    socket.on("connect", () => {
      setSocketConnected(true);
      createPeerConnection();
      socket.emit("join-room", roomId);
    });

    socket.off("disconnect");
    socket.on("disconnect", () => setSocketConnected(false));

    socket.off("user-connected");
    socket.on("user-connected", ({ userId }: { userId: string }) => {
      remoteSocketIdRef.current = userId;
      const pc = createPeerConnection();
      if (pc.localDescription) return;
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          const desc = pc.localDescription;
          if (desc) socket.emit("offer", { to: userId, offer: { type: desc.type, sdp: desc.sdp } });
        })
        .catch((err) => console.error("[MeetingRoom] createOffer error:", err));
    });

    socket.off("offer");
    socket.on("offer", async ({ from, offer }: { from: string; offer: RTCSessionDescriptionInit }) => {
      if (!from || !offer) return;
      remoteSocketIdRef.current = from;
      const pc = createPeerConnection();
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        const desc = pc.localDescription;
        if (desc) socket.emit("answer", { to: from, answer: { type: desc.type, sdp: desc.sdp } });
      } catch (err) {
        console.error("[MeetingRoom] offer handler error:", err);
      }
    });

    socket.off("answer");
    socket.on("answer", async ({ answer }: { answer: RTCSessionDescriptionInit }) => {
      if (!answer) return;
      const pc = peerConnectionRef.current;
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
      } catch (err) {
        console.error("[MeetingRoom] answer handler error:", err);
      }
    });

    socket.off("ice-candidate");
    socket.on("ice-candidate", async ({ candidate }: { candidate: RTCIceCandidateInit }) => {
      if (!candidate) return;
      const pc = peerConnectionRef.current;
      if (!pc || pc.remoteDescription == null) return;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.error("[MeetingRoom] addIceCandidate error:", err);
      }
    });

    return () => {
      socket.off("connect");
      socket.off("disconnect");
      socket.off("user-connected");
      socket.off("offer");
      socket.off("answer");
      socket.off("ice-candidate");
      socket.disconnect();
      socketRef.current = null;
      peerConnectionRef.current?.close();
      peerConnectionRef.current = null;
      tracksAddedRef.current = false;
      remoteStreamRef.current = null;
      remoteSocketIdRef.current = null;
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      setHasRemoteStream(false);
      setSocketConnected(false);
    };
  }, [roomId, localStream]);

  useEffect(() => {
    if (!hasRemoteStream || !remoteStreamRef.current || !remoteVideoRef.current) return;
    const el = remoteVideoRef.current;
    if (el.srcObject !== remoteStreamRef.current) {
      el.srcObject = remoteStreamRef.current;
      el.muted = false;
      el.play().catch(() => {});
    }
  }, [hasRemoteStream]);

  return { remoteVideoRef, hasRemoteStream, socketConnected, leave };
}
