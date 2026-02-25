"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Acquires user media (camera + microphone). Keeps stream in a ref so End Call can
 * always stop tracks immediately; also exposes localVideoRef for the video element.
 * Cleanup on unmount: stop all tracks, clear video srcObject.
 */
export function useLocalStream() {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;

    navigator.mediaDevices
      .getUserMedia({ video: true, audio: true })
      .then((s) => {
        stream = s;
        localStreamRef.current = s;
        setLocalStream(s);
        setError(null);
        const audioTracks = s.getAudioTracks();
        audioTracks.forEach((track, i) => {
          console.log("[useLocalStream] Audio track:", i, "exists:", !!track, "enabled:", track.enabled, "readyState:", track.readyState, "live:", track.readyState === "live");
        });
        if (audioTracks.length === 0) console.warn("[useLocalStream] No audio tracks in stream");
        if (localVideoRef.current) localVideoRef.current.srcObject = s;
      })
      .catch((err) => {
        console.error("[useLocalStream] getUserMedia error:", err);
        setError(err?.message ?? "Could not access camera or microphone");
      });

    return () => {
      const toStop = localStreamRef.current ?? stream;
      toStop?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setLocalStream(null);
      if (localVideoRef.current) localVideoRef.current.srcObject = null;
    };
  }, []);

  // Keep video element in sync if ref attaches after stream is set
  useEffect(() => {
    if (localStream && localVideoRef.current && localVideoRef.current.srcObject !== localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  return { localStream, localVideoRef, localStreamRef, error };
}
