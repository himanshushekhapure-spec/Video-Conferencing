"use client";

/**
 * useMediaDevices — robust media capture hook
 *
 * Tries progressively relaxed constraint sets until one works.
 * This guarantees video always appears even on restrictive OS/browser combos.
 *
 * Why the constraint waterfall?
 *  • Windows: System AEC forces AGC on — autoGainControl:false can throw OverconstrainedError
 *  • Some browsers: sampleRate / sampleSize constraints not honoured — OverconstrainedError
 *  • Some devices: HD resolution min constraints too strict — OverconstrainedError
 *
 * Waterfall (each tried in order, stops on first success):
 *  1. Ideal: 720p video + voice-optimised audio (no AGC, latency hint)
 *  2. Relax audio: same video + browser-default audio (AGC/AEC managed by OS)
 *  3. Relax video: any camera + browser-default audio
 *  4. Bare: let browser pick everything (never fails if device exists)
 */

import { useEffect, useRef, useState, useCallback } from "react";

// ─────────────────────────────────────────────────────────────────────────────

/** HD 720p video constraints. */
export const HD_VIDEO_CONSTRAINTS: MediaTrackConstraints = {
    width: { ideal: 1280, min: 320 },
    height: { ideal: 720, min: 240 },
    frameRate: { ideal: 30, max: 60 },
    facingMode: "user",
};

/**
 * Voice-optimised audio — best quality when the OS supports it.
 * echoCancellation + noiseSuppression are kept on (always safe).
 * autoGainControl: true — keeps both sides at consistent volume on video calls.
 * NOT used as a hard constraint; if it throws we fall back gracefully.
 */
export const HD_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
};

/**
 * Safe audio fallback — let OS/browser handle all processing.
 * Always works: AEC, AGC, NS are all at OS defaults.
 */
const SAFE_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
};

// ─────────────────────────────────────────────────────────────────────────────

function getMicErrorMessage(err: unknown): string {
    if (!(err instanceof Error)) return "Could not access camera or microphone.";
    const name = (err as DOMException).name ?? "";
    const msg = err.message ?? "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError")
        return "🎤 Microphone/camera permission denied. Click the 🔒 lock icon and allow access, then reload.";
    if (name === "NotFoundError" || name === "DevicesNotFoundError")
        return "🎤 No microphone or camera found. Please connect a device and reload.";
    if (name === "NotReadableError" || name === "TrackStartError")
        return "🎤 Your microphone is already in use by another app. Close it and reload.";
    if (name === "SecurityError")
        return "🎤 Media access blocked. Please use HTTPS or localhost.";
    return `🎤 Could not access camera or microphone: ${msg}`;
}

// ─────────────────────────────────────────────────────────────────────────────

export interface UseMediaDevicesResult {
    localStream: MediaStream | null;
    localStreamRef: React.MutableRefObject<MediaStream | null>;
    localVideoRef: React.RefObject<HTMLVideoElement | null>;
    mediaError: string | null;
    acquiringMedia: boolean;
    applyVideoConstraints: (c: MediaTrackConstraints) => Promise<void>;
}

export function useMediaDevices(): UseMediaDevicesResult {
    const [localStream, setLocalStream] = useState<MediaStream | null>(null);
    const [mediaError, setMediaError] = useState<string | null>(null);
    const [acquiringMedia, setAcquiringMedia] = useState(false);

    const localStreamRef = useRef<MediaStream | null>(null);
    const localVideoRef = useRef<HTMLVideoElement>(null);
    const mediaRequestedRef = useRef(false);

    useEffect(() => {
        // React Strict Mode invokes effects twice in dev.
        // Guard prevents double getUserMedia calls.
        if (mediaRequestedRef.current) return;
        mediaRequestedRef.current = true;
        setAcquiringMedia(true);

        let active = true; // tracks whether this effect invocation is still live

        async function acquire(): Promise<MediaStream> {
            // ── Attempt 1: HD video + voice-optimised audio ───────────────────────
            try {
                return await navigator.mediaDevices.getUserMedia({
                    video: HD_VIDEO_CONSTRAINTS,
                    audio: HD_AUDIO_CONSTRAINTS,
                });
            } catch (e1) {
                console.warn("[media] attempt 1 failed:", (e1 as Error).message);
            }

            // ── Attempt 2: HD video + safe OS-default audio ───────────────────────
            // Catches: Windows AGC-lock, sampleRate/sampleSize constraints rejected
            try {
                return await navigator.mediaDevices.getUserMedia({
                    video: HD_VIDEO_CONSTRAINTS,
                    audio: SAFE_AUDIO_CONSTRAINTS,
                });
            } catch (e2) {
                console.warn("[media] attempt 2 failed:", (e2 as Error).message);
            }

            // ── Attempt 3: Any camera + safe audio ───────────────────────────────
            // Catches: min-resolution constraints too strict for the device
            try {
                return await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: "user" },
                    audio: SAFE_AUDIO_CONSTRAINTS,
                });
            } catch (e3) {
                console.warn("[media] attempt 3 failed:", (e3 as Error).message);
            }

            // ── Attempt 4: Bare — let browser choose everything ───────────────────
            // This is the last resort; it only fails if no device exists at all
            // or if the user denies permission.
            return navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        }

        acquire()
            .then((stream) => {
                if (!active) {
                    // Effect was cleaned up before we got the stream — stop tracks immediately
                    stream.getTracks().forEach((t) => t.stop());
                    return;
                }

                localStreamRef.current = stream;
                setLocalStream(stream);
                setMediaError(null);

                const vt = stream.getVideoTracks()[0];
                const at = stream.getAudioTracks()[0];
                console.log("[media] ✅ stream acquired", {
                    videoTrack: vt?.label,
                    videoSettings: vt?.getSettings(),
                    audioTrack: at?.label,
                    audioSettings: at?.getSettings(),
                });

                // Attach to hidden local video element (always muted — prevents echo)
                const el = localVideoRef.current;
                if (el && el.srcObject !== stream) {
                    el.srcObject = stream;
                    el.muted = true;
                    el.volume = 0;
                    el.play().catch(() => { /* autoplay is fine for muted video */ });
                }
            })
            .catch((err) => {
                if (!active) return;
                console.error("[media] getUserMedia failed after all attempts:", err);
                mediaRequestedRef.current = false; // allow user to retry
                setMediaError(getMicErrorMessage(err));
            })
            .finally(() => {
                if (active) setAcquiringMedia(false);
            });

        return () => {
            active = false;
            // Stop all tracks and wipe refs on unmount or Strict-Mode re-run
            const stream = localStreamRef.current;
            if (stream) {
                stream.getTracks().forEach((t) => t.stop());
                localStreamRef.current = null;
            }
            mediaRequestedRef.current = false;
            setLocalStream(null);
            const el = localVideoRef.current;
            if (el) el.srcObject = null;
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Sync: attach stream to video element if it mounts after stream ──────────
    // This handles the timing where the <video> ref is not yet available when
    // getUserMedia resolves (first render, lazy mount, etc.)
    useEffect(() => {
        const el = localVideoRef.current;
        const s = localStream;
        if (!el || !s || el.srcObject === s) return;
        el.srcObject = s;
        el.muted = true;
        el.volume = 0;
        el.play().catch(() => { /* autoplay is fine for muted video */ });
    }, [localStream]);

    const applyVideoConstraints = useCallback(async (c: MediaTrackConstraints) => {
        const vt = localStreamRef.current?.getVideoTracks()[0];
        if (!vt) return;
        try {
            await vt.applyConstraints(c);
            console.log("[media] applyVideoConstraints OK", c);
        } catch (e) {
            console.warn("[media] applyVideoConstraints failed:", e);
        }
    }, []);

    return {
        localStream,
        localStreamRef,
        localVideoRef,
        mediaError,
        acquiringMedia,
        applyVideoConstraints,
    };
}
