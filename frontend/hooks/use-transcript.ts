"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { type Socket } from "socket.io-client";

export type Speaker = "host" | "guest";

export interface TranscriptLine {
    speaker: Speaker;
    text: string;
    ts: number;
}

export interface UseTranscriptOptions {
    roomId: string;
    role: Speaker;
    socketRef: React.MutableRefObject<Socket | null>;
}

export interface UseTranscriptResult {
    lines: TranscriptLine[];
    fullText: string;
    clearTranscript: () => void;
    /** false when the browser doesn't support the Web Speech API */
    speechSupported: boolean;
    /** Live in-progress speech (not yet committed as a final line) */
    interimText: string;
}

// ── Web Speech API: minimal inline types ─────────────────────────────────────

interface ISpeechRecognitionResult {
    readonly isFinal: boolean;
    readonly length: number;
    item(index: number): { transcript: string };
    [index: number]: { transcript: string };
}

interface ISpeechRecognitionResultList {
    readonly length: number;
    item(index: number): ISpeechRecognitionResult;
    [index: number]: ISpeechRecognitionResult;
}

interface ISpeechRecognitionEvent extends Event {
    readonly resultIndex: number;
    readonly results: ISpeechRecognitionResultList;
}

interface ISpeechRecognitionErrorEvent extends Event {
    readonly error: string;
}

interface ISpeechRecognition extends EventTarget {
    lang: string;
    interimResults: boolean;
    continuous: boolean;
    maxAlternatives: number;
    onresult: ((e: ISpeechRecognitionEvent) => void) | null;
    onerror: ((e: ISpeechRecognitionErrorEvent) => void) | null;
    onend: (() => void) | null;
    start(): void;
    stop(): void;
    abort(): void;
}

function getSpeechRecognition(): ISpeechRecognition | null {
    if (typeof window === "undefined") return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    return Ctor ? (new Ctor() as ISpeechRecognition) : null;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const DEDUP_WINDOW_MS = 5_000;   // ignore identical line from same speaker within 5s
const DEDUP_LOOKBACK = 5;        // check last 5 lines
const BATCH_FLUSH_MS = 800;      // flush buffered lines to React state every 800ms
const MAX_LINES = 500;      // cap transcript length to avoid memory growth

/**
 * Production-grade transcript hook.
 *
 * Architecture:
 *  • SpeechRecognition runs on the LOCAL mic only (never mixes remote stream).
 *  • A ref-based line buffer absorbs rapid final results and flushes to React
 *    state every BATCH_FLUSH_MS — prevents re-render on every word.
 *  • Interim text is updated via requestAnimationFrame so it never blocks the
 *    UI thread even with fast speakers.
 *  • A single recognition instance guard prevents duplicate recognizers.
 *  • Auto-restart on unexpected stop (guarded against fatal errors).
 *  • Remote peer transcript comes over Socket.IO "peer-transcript" events.
 */
export function useTranscript({
    roomId,
    role,
    socketRef,
}: UseTranscriptOptions): UseTranscriptResult {

    // ── State — React state only holds what the UI needs to render ────────────
    const [lines, setLines] = useState<TranscriptLine[]>([]);
    const [interimText, setInterimText] = useState("");

    // ── Refs — performance-critical path never touches React state directly ───
    const lineBufferRef = useRef<TranscriptLine[]>([]); // unflushed final lines
    const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const rafHandleRef = useRef<number | null>(null);
    const recognitionRef = useRef<ISpeechRecognition | null>(null);
    const stoppedRef = useRef(false);   // true → don't auto-restart
    const startedRef = useRef(false);   // single-instance guard

    const [speechSupported, setSpeechSupported] = useState(() => {
        if (typeof window === "undefined") return true;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const w = window as any;
        return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
    });

    // ── Dedup helper (pure, no state access) ─────────────────────────────────
    const isDuplicate = useCallback((
        existing: TranscriptLine[],
        candidate: TranscriptLine,
    ): boolean => {
        const recent = existing.slice(-DEDUP_LOOKBACK);
        return recent.some(
            (l) =>
                l.speaker === candidate.speaker &&
                l.text === candidate.text &&
                Math.abs(l.ts - candidate.ts) < DEDUP_WINDOW_MS,
        );
    }, []);

    // ── Flush buffer → React state (batched) ─────────────────────────────────
    const flushBuffer = useCallback(() => {
        flushTimerRef.current = null;
        const pending = lineBufferRef.current.splice(0); // drain buffer atomically
        if (pending.length === 0) return;

        setLines((prev) => {
            let next = prev;
            for (const line of pending) {
                if (!isDuplicate(next, line)) {
                    next = [...next, line];
                }
            }
            // Cap total length — drop oldest lines when very long
            return next.length > MAX_LINES ? next.slice(-MAX_LINES) : next;
        });
    }, [isDuplicate]);

    // ── Schedule a flush (idempotent — won't double-schedule) ────────────────
    const scheduleFlush = useCallback(() => {
        if (flushTimerRef.current !== null) return;
        flushTimerRef.current = setTimeout(flushBuffer, BATCH_FLUSH_MS);
    }, [flushBuffer]);

    // ── Enqueue a line (called from recognition and socket handler) ───────────
    const enqueueLine = useCallback((line: TranscriptLine) => {
        // Also dedup against pending buffer before enqueuing
        const isDupInBuffer = lineBufferRef.current
            .slice(-DEDUP_LOOKBACK)
            .some(
                (l) =>
                    l.speaker === line.speaker &&
                    l.text === line.text &&
                    Math.abs(l.ts - line.ts) < DEDUP_WINDOW_MS,
            );
        if (isDupInBuffer) return;
        lineBufferRef.current.push(line);
        scheduleFlush();
    }, [scheduleFlush]);

    // ── Local speech recognition ──────────────────────────────────────────────
    useEffect(() => {
        if (!roomId) return;

        // Single-instance guard — prevents double recognizer in React Strict Mode
        if (startedRef.current) return;
        startedRef.current = true;
        stoppedRef.current = false;

        const recognition = getSpeechRecognition();
        if (!recognition) {
            console.warn("[transcript] Web Speech API not supported.");
            setSpeechSupported(false);
            startedRef.current = false;
            return;
        }

        // ── Configuration ───────────────────────────────────────────────────
        // continuous + interimResults = real-time word-by-word display.
        // We only feed the LOCAL mic stream to recognition — the remote stream
        // is NEVER passed here, so speaker identification is accurate:
        //   local mic → "host" or "guest" (whoever loaded this page)
        //   remote peer → arrives via "peer-transcript" socket event
        recognition.lang = "en-US";
        recognition.interimResults = true;   // word-by-word live updates
        recognition.continuous = true;   // keep running across pauses
        recognition.maxAlternatives = 1;
        recognitionRef.current = recognition;

        // ── onresult ────────────────────────────────────────────────────────
        recognition.onresult = (event: ISpeechRecognitionEvent) => {
            let interimAccum = "";

            for (let i = event.resultIndex; i < event.results.length; i++) {
                const transcript = event.results[i][0].transcript;

                if (event.results[i].isFinal) {
                    const text = transcript.trim();
                    if (!text) continue;

                    // Clear interim display immediately on final commit
                    // (don't wait for RAF — looks snappier)
                    setInterimText("");

                    const line: TranscriptLine = { speaker: role, text, ts: Date.now() };
                    enqueueLine(line);

                    // Emit to remote peer over Socket.IO
                    const sock = socketRef.current;
                    if (sock?.connected) {
                        sock.emit("live-transcript", { roomId, speaker: role, text });
                    }
                } else {
                    interimAccum += transcript;
                }
            }

            // Update interim text via rAF — off the main thread hot path,
            // prevents layout thrash when the speaker talks very fast.
            if (interimAccum) {
                const trimmed = interimAccum.trim();
                if (rafHandleRef.current !== null) {
                    cancelAnimationFrame(rafHandleRef.current);
                }
                rafHandleRef.current = requestAnimationFrame(() => {
                    rafHandleRef.current = null;
                    setInterimText(trimmed);
                });
            }
        };

        // ── onerror ─────────────────────────────────────────────────────────
        recognition.onerror = (e: ISpeechRecognitionErrorEvent) => {
            // Non-fatal: browser paused us momentarily — onend will restart
            if (e.error === "no-speech" || e.error === "aborted") return;

            // Fatal: stop the restart loop immediately to avoid tight spin
            if (
                e.error === "not-allowed" ||
                e.error === "audio-capture" ||
                e.error === "service-not-allowed"
            ) {
                stoppedRef.current = true;
                recognitionRef.current = null;
                setSpeechSupported(false);
                console.warn("[transcript] Fatal recognition error:", e.error);
                return;
            }

            console.warn("[transcript] SpeechRecognition error:", e.error);
        };

        // ── onend — auto restart unless explicitly stopped ───────────────────
        recognition.onend = () => {
            if (!stoppedRef.current && recognitionRef.current) {
                try {
                    recognitionRef.current.start();
                } catch {
                    /* already starting — ignore */
                }
            }
        };

        try { recognition.start(); } catch { /* already started */ }

        return () => {
            stoppedRef.current = true;
            startedRef.current = false;
            recognitionRef.current = null;

            // Cancel pending rAF and flush timer
            if (rafHandleRef.current !== null) {
                cancelAnimationFrame(rafHandleRef.current);
                rafHandleRef.current = null;
            }
            if (flushTimerRef.current !== null) {
                clearTimeout(flushTimerRef.current);
                flushTimerRef.current = null;
            }

            setInterimText("");
            try { recognition.stop(); } catch { /* ignore */ }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [roomId, role]);

    // ── Remote peer transcript listener ──────────────────────────────────────
    // socket.off before socket.on prevents duplicate listeners across
    // React Strict Mode double-invocations.
    // Retry loop covers the race where socket is created slightly after mount.
    useEffect(() => {
        if (!roomId) return;

        function onPeerTranscript({ speaker, text }: { speaker: string; text: string }) {
            if (!speaker || !text) return;
            enqueueLine({ speaker: speaker as Speaker, text, ts: Date.now() });
        }

        function attach(): boolean {
            const sock = socketRef.current;
            if (!sock) return false;
            sock.off("peer-transcript");
            sock.on("peer-transcript", onPeerTranscript);
            return true;
        }

        if (attach()) {
            return () => { socketRef.current?.off("peer-transcript", onPeerTranscript); };
        }

        // Socket not ready yet — retry with back-off
        const RETRY_DELAYS_MS = [50, 150, 400, 1000];
        const timers: ReturnType<typeof setTimeout>[] = [];
        let registered = false;

        RETRY_DELAYS_MS.forEach((delay) => {
            const id = setTimeout(() => {
                if (!registered && attach()) {
                    registered = true;
                    timers.forEach(clearTimeout);
                }
            }, delay);
            timers.push(id);
        });

        return () => {
            timers.forEach(clearTimeout);
            socketRef.current?.off("peer-transcript", onPeerTranscript);
        };
    }, [roomId, enqueueLine, socketRef]);

    // ── Controls ──────────────────────────────────────────────────────────────

    const clearTranscript = useCallback(() => {
        lineBufferRef.current = [];
        setLines([]);
        setInterimText("");
    }, []);

    // fullText is derived — not stored separately to avoid double memory
    const fullText = lines
        .map((l) => `${l.speaker === "host" ? "Host" : "Guest"}: ${l.text}`)
        .join("\n");

    return { lines, fullText, clearTranscript, speechSupported, interimText };
}
