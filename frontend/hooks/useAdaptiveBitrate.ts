"use client";

/**
 * useAdaptiveBitrate — network-adaptive quality control hook
 *
 * Polls RTCPeerConnection.getStats() every 3 seconds.
 * Maintains a sliding window of outbound bitrate samples.
 * Reacts to congestion by lowering video resolution (audio is never degraded).
 * Recovers to HD when the network stabilises.
 *
 * Quality ladder (matching Google Meet / Zoom):
 *   HIGH   — 720p 30fps  (default)
 *   MEDIUM — 480p 24fps  (mild congestion)
 *   LOW    — 360p 15fps  (severe congestion / TURN relay)
 */

import { useEffect, useRef } from "react";

// Bitrate thresholds  (bits per second)
const BITRATE_HIGH_FLOOR = 900_000;  // > 900 kbps → promote to HIGH
const BITRATE_MEDIUM_FLOOR = 400_000;  // > 400 kbps → stay/promote to MEDIUM
const POLL_INTERVAL_MS = 3_000;    // sample every 3 s
const SAMPLES_NEEDED = 3;        // need N consecutive samples before switching

type QualityLevel = "high" | "medium" | "low";

interface QualityPreset {
    video: MediaTrackConstraints;
    label: string;
}

const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
    high: {
        label: "HIGH (720p 30fps)",
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    },
    medium: {
        label: "MEDIUM (480p 24fps)",
        video: { width: { ideal: 854 }, height: { ideal: 480 }, frameRate: { ideal: 24 } },
    },
    low: {
        label: "LOW (360p 15fps)",
        video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15 } },
    },
};

export interface UseAdaptiveBitrateOptions {
    peerConnectionRef: React.MutableRefObject<RTCPeerConnection | null>;
    applyVideoConstraints: (c: MediaTrackConstraints) => Promise<void>;
    /**
     * Called whenever quality changes. Use this for a debug overlay
     * or to show the user an indicator that quality was reduced.
     */
    onQualityChange?: (level: QualityLevel, bitrateKbps: number) => void;
    enabled?: boolean;    // set false to disable the loop (e.g. when track is off)
}

export function useAdaptiveBitrate({
    peerConnectionRef,
    applyVideoConstraints,
    onQualityChange,
    enabled = true,
}: UseAdaptiveBitrateOptions): void {
    const prevBytesRef = useRef<number>(0);
    const prevTimestampRef = useRef<number>(0);
    const currentQualityRef = useRef<QualityLevel>("high");
    const samplesRef = useRef<QualityLevel[]>([]);

    useEffect(() => {
        if (!enabled) return;

        const timer = setInterval(async () => {
            const pc = peerConnectionRef.current;
            if (!pc || pc.connectionState !== "connected") return;

            let outboundBytesTotal = 0;

            try {
                const statsReport = await pc.getStats();
                statsReport.forEach((stat) => {
                    // Sum across all outbound-rtp streams (audio + video combined;
                    // we use total bytes as a proxy for connection health)
                    if (stat.type === "outbound-rtp" && typeof stat.bytesSent === "number") {
                        outboundBytesTotal += stat.bytesSent as number;
                    }
                });
            } catch {
                return; // getStats can throw when PC is closing
            }

            const now = performance.now();
            const prevBytes = prevBytesRef.current;
            const prevTimestamp = prevTimestampRef.current;

            prevBytesRef.current = outboundBytesTotal;
            prevTimestampRef.current = now;

            if (prevTimestamp === 0) return; // first sample — no delta yet

            const deltaBits = (outboundBytesTotal - prevBytes) * 8;
            const deltaSec = (now - prevTimestamp) / 1000;
            const bitrateKbps = deltaSec > 0 ? Math.round(deltaBits / deltaSec / 1000) : 0;
            const bitsPerSec = bitrateKbps * 1000;

            // Determine target quality for this sample
            let targetQuality: QualityLevel;
            if (bitsPerSec >= BITRATE_HIGH_FLOOR) targetQuality = "high";
            else if (bitsPerSec >= BITRATE_MEDIUM_FLOOR) targetQuality = "medium";
            else targetQuality = "low";

            // Collect into sliding window
            samplesRef.current.push(targetQuality);
            if (samplesRef.current.length > SAMPLES_NEEDED)
                samplesRef.current.shift();

            // Only switch when ALL recent samples agree
            const allAgree = samplesRef.current.length === SAMPLES_NEEDED &&
                samplesRef.current.every((s) => s === targetQuality);

            if (!allAgree || targetQuality === currentQualityRef.current) return;

            currentQualityRef.current = targetQuality;
            const preset = QUALITY_PRESETS[targetQuality];

            console.log(
                `[useAdaptiveBitrate] quality → ${preset.label} (${bitrateKbps} kbps)`
            );
            onQualityChange?.(targetQuality, bitrateKbps);

            // Apply new constraints to the capture track (no renegotiation needed)
            await applyVideoConstraints(preset.video);

            // Also nudge the sender's maxBitrate so the encoder budget matches
            const videoSender = pc.getSenders().find((s) => s.track?.kind === "video");
            if (videoSender) {
                const params = videoSender.getParameters();
                if (params.encodings?.length > 0) {
                    const capMap: Record<QualityLevel, number> = {
                        high: 2_500_000,
                        medium: 1_000_000,
                        low: 500_000,
                    };
                    params.encodings[0].maxBitrate = capMap[targetQuality];
                    params.encodings[0].maxFramerate = targetQuality === "low" ? 15 :
                        targetQuality === "medium" ? 24 : 30;
                    videoSender.setParameters(params).catch(() => {/* ignore */ });
                }
            }

            // Audio sender is intentionally NEVER touched — audio quality is priority.
        }, POLL_INTERVAL_MS);

        return () => clearInterval(timer);
    }, [enabled, peerConnectionRef, applyVideoConstraints, onQualityChange]);
}
