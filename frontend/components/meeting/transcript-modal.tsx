"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { X, FileText, GripHorizontal } from "lucide-react";
import type { TranscriptLine } from "@/hooks/use-transcript";

interface TranscriptModalProps {
    open: boolean;
    onClose: () => void;
    meetingName: string;
    lines: TranscriptLine[];
    /** Live in-progress speech — shows as an animated typing bubble */
    interimText?: string;
    /** The local user's role — used to style the interim bubble correctly */
    role?: "host" | "guest";
}

const PANEL_W = 352; // px — keep in sync with the width class below
const PANEL_MIN_H = 200;

/**
 * Live in-meeting transcript panel — draggable floating window.
 * Default position: left side of the screen, above the control bar.
 * Drag handle: the header bar (mouse + touch).
 */
export function TranscriptModal({ open, onClose, meetingName, lines, interimText = "", role = "host" }: TranscriptModalProps) {
    const bottomRef = useRef<HTMLDivElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);

    // null = not yet initialised (avoids SSR mismatch)
    const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
    const [dragging, setDragging] = useState(false);
    const dragOrigin = useRef<{ mx: number; my: number; px: number; py: number } | null>(null);

    // Set default position on first open (client-side only)
    useEffect(() => {
        if (open && pos === null) {
            const panelH = panelRef.current?.offsetHeight ?? 460;
            setPos({
                x: 16,                                           // left side
                y: Math.max(16, window.innerHeight - panelH - 100), // above control bar
            });
        }
    }, [open, pos]);

    // Auto-scroll to newest committed line (not on every interim change)
    const prevLinesLen = useRef(lines.length);
    useEffect(() => {
        if (!open) return;
        if (lines.length !== prevLinesLen.current) {
            prevLinesLen.current = lines.length;
            bottomRef.current?.scrollIntoView({ behavior: "smooth" });
        }
    }, [lines.length, open]);

    // Clamp helper — keeps panel fully inside the viewport
    const clamp = useCallback((x: number, y: number) => {
        return {
            x: Math.max(0, Math.min(window.innerWidth - PANEL_W, x)),
            y: Math.max(0, Math.min(window.innerHeight - PANEL_MIN_H, y)),
        };
    }, []);

    // ── Drag start (shared by mouse and touch) ────────────────────────────────
    const startDrag = useCallback((clientX: number, clientY: number) => {
        // If pos is null (first-frame before the init effect fires), construct a
        // fallback from the current panel DOM position so drag still works.
        const currentPos = pos ?? {
            x: panelRef.current?.getBoundingClientRect().left ?? 16,
            y: panelRef.current?.getBoundingClientRect().top ?? Math.max(16, window.innerHeight - 520),
        };
        dragOrigin.current = { mx: clientX, my: clientY, px: currentPos.x, py: currentPos.y };
        setDragging(true);

        function onMove(e: MouseEvent | TouchEvent) {
            if (!dragOrigin.current) return;
            const cx = "touches" in e ? (e as TouchEvent).touches[0].clientX : (e as MouseEvent).clientX;
            const cy = "touches" in e ? (e as TouchEvent).touches[0].clientY : (e as MouseEvent).clientY;
            const { mx, my, px, py } = dragOrigin.current;
            setPos(clamp(px + cx - mx, py + cy - my));
        }

        function onEnd() {
            dragOrigin.current = null;
            setDragging(false);
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onEnd);
            window.removeEventListener("touchmove", onMove);
            window.removeEventListener("touchend", onEnd);
        }

        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onEnd);
        window.addEventListener("touchmove", onMove, { passive: true });
        window.addEventListener("touchend", onEnd);
    }, [pos, clamp]);

    // ── Clamp position on window resize so panel never goes off-screen ────────
    useEffect(() => {
        function onResize() {
            setPos((prev) => prev ? clamp(prev.x, prev.y) : prev);
        }
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, [clamp]);

    // ── Escape key closes the panel (consistent with SavedTranscriptModal) ────
    useEffect(() => {
        if (!open) return;
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape") onClose();
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [open, onClose]);

    if (!open) return null;

    return (
        <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Live transcript"
            style={
                pos
                    ? { position: "fixed", left: pos.x, top: pos.y, width: PANEL_W, zIndex: 50 }
                    : { position: "fixed", left: 16, bottom: 100, width: PANEL_W, zIndex: 50 }
            }
            className="flex flex-col overflow-hidden rounded-2xl border border-neutral-700 bg-neutral-900 shadow-2xl"
        >
            {/* ── Drag handle / header ──────────────────────────────────────── */}
            <div
                className={[
                    "flex items-center justify-between border-b border-neutral-700 px-4 py-3",
                    "select-none",
                    dragging ? "cursor-grabbing" : "cursor-grab",
                ].join(" ")}
                onMouseDown={(e) => { e.preventDefault(); startDrag(e.clientX, e.clientY); }}
                onTouchStart={(e) => startDrag(e.touches[0].clientX, e.touches[0].clientY)}
                title="Drag to move"
            >
                <div className="flex items-center gap-2">
                    <FileText className="size-4 text-blue-400" />
                    <span className="text-sm font-semibold text-white">Live Transcript</span>
                    {meetingName && (
                        <span className="max-w-[120px] truncate text-xs text-neutral-400">· {meetingName}</span>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    <GripHorizontal className="size-4 text-neutral-500" aria-hidden />
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close transcript"
                        className="rounded-full p-1 text-neutral-400 transition hover:bg-neutral-700 hover:text-white"
                        onMouseDown={(e) => e.stopPropagation()} // don't start drag when clicking ×
                    >
                        <X className="size-4" />
                    </button>
                </div>
            </div>

            {/* ── Body ─────────────────────────────────────────────────────── */}
            <div className="flex-1 overflow-y-auto p-4" style={{ maxHeight: "320px", minHeight: "120px" }}>
                {lines.length === 0 && !interimText ? (
                    <p className="text-center text-xs text-neutral-500">
                        Waiting for speech…
                    </p>
                ) : (
                    <ul className="space-y-2">
                        {/* Virtualize: only render last 100 lines in the live panel.
                            All lines are still in state and saved to DB on leave. */}
                        {lines.length > 100 && (
                            <li className="text-center text-[10px] text-neutral-600 py-1">
                                — {lines.length - 100} earlier lines hidden —
                            </li>
                        )}
                        {lines.slice(-100).map((line, i) => (
                            <li key={`${line.ts}-${line.speaker}-${i}`} className={`flex gap-2 ${line.speaker === "host" ? "justify-start" : "justify-end"}`}>
                                <div
                                    className={[
                                        "max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed",
                                        line.speaker === "host"
                                            ? "rounded-tl-none bg-blue-600/80 text-white"
                                            : "rounded-tr-none bg-emerald-700/80 text-white",
                                    ].join(" ")}
                                >
                                    <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide opacity-70">
                                        {line.speaker === "host" ? "Host" : "Guest"}
                                    </span>
                                    {line.text}
                                    <span className="mt-1 block text-right text-[9px] opacity-40">
                                        {new Date(line.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                                    </span>
                                </div>
                            </li>
                        ))}

                        {/* ── Live interim typing bubble ── */}
                        {interimText && (
                            <li className={`flex gap-2 ${role === "host" ? "justify-start" : "justify-end"}`}>
                                <div
                                    className={[
                                        "max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed italic opacity-60 animate-pulse",
                                        role === "host"
                                            ? "rounded-tl-none bg-blue-600/40 text-white"
                                            : "rounded-tr-none bg-emerald-700/40 text-white",
                                    ].join(" ")}
                                >
                                    <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide opacity-70">
                                        {role === "host" ? "Host" : "Guest"} · listening…
                                    </span>
                                    {interimText}
                                </div>
                            </li>
                        )}
                    </ul>
                )}
                <div ref={bottomRef} />
            </div>

            {/* ── Footer ───────────────────────────────────────────────────── */}
            <div className="border-t border-neutral-700 px-4 py-2 flex items-center justify-between">
                <p className="text-xs text-neutral-500">{lines.length} line{lines.length !== 1 ? "s" : ""} captured</p>
                {interimText && (
                    <span className="flex items-center gap-1 text-[10px] text-blue-400 animate-pulse">
                        <span className="inline-block size-1.5 rounded-full bg-blue-400" />
                        listening
                    </span>
                )}
            </div>
        </div>
    );
}


// ── Saved‐transcript viewer modal (Dashboard) ─────────────────────────────────

export interface SavedTranscript {
    id: string;
    meetingId: string;
    meetingName: string;
    transcript: string;
    createdAt: string;
}

interface SavedTranscriptModalProps {
    record: SavedTranscript | null;
    onClose: () => void;
}

/**
 * Dashboard modal: shows the full transcript of a past meeting.
 */
export function SavedTranscriptModal({ record, onClose }: SavedTranscriptModalProps) {
    const scrollRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape") onClose();
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [onClose]);

    if (!record) return null;

    const lines = record.transcript
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);

    function formatDate(iso: string) {
        try {
            return new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
        } catch {
            return iso;
        }
    }

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Meeting transcript"
            style={{ backgroundColor: "rgba(0,0,0,0.7)" }}
            onClick={onClose}
        >
            <div
                className="flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-neutral-700 bg-neutral-900 shadow-2xl"
                style={{ maxHeight: "85vh" }}
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-start justify-between border-b border-neutral-700 px-6 py-4">
                    <div>
                        <h2 className="text-lg font-semibold text-white">{record.meetingName}</h2>
                        <p className="mt-0.5 font-mono text-xs text-neutral-400">
                            {record.meetingId} · {formatDate(record.createdAt)}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        className="ml-4 shrink-0 rounded-full p-1.5 text-neutral-400 transition hover:bg-neutral-700 hover:text-white"
                    >
                        <X className="size-5" />
                    </button>
                </div>

                {/* Transcript */}
                <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
                    {lines.length === 0 ? (
                        <p className="text-center text-sm text-neutral-500">No transcript content.</p>
                    ) : (
                        lines.map((line, i) => {
                            const isHost = line.startsWith("Host:");
                            const isGuest = line.startsWith("Guest:");
                            const speaker = isHost ? "Host" : isGuest ? "Guest" : null;
                            const text = speaker ? line.slice(speaker.length + 1).trim() : line;
                            return (
                                <div key={i} className={`flex gap-3 ${isGuest ? "flex-row-reverse" : "flex-row"}`}>
                                    <div
                                        className={[
                                            "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white",
                                            isHost ? "bg-blue-600" : isGuest ? "bg-emerald-600" : "bg-neutral-600",
                                        ].join(" ")}
                                    >
                                        {isHost ? "H" : isGuest ? "G" : "?"}
                                    </div>
                                    <div
                                        className={[
                                            "max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed text-white",
                                            isHost ? "rounded-tl-none bg-blue-600/30" : isGuest ? "rounded-tr-none bg-emerald-700/30" : "bg-neutral-700/50",
                                        ].join(" ")}
                                    >
                                        {speaker && (
                                            <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide opacity-60">
                                                {speaker}
                                            </span>
                                        )}
                                        {text}
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>

                {/* Footer */}
                <div className="border-t border-neutral-700 px-6 py-3 text-center">
                    <p className="text-xs text-neutral-500">{lines.length} line{lines.length !== 1 ? "s" : ""}</p>
                </div>
            </div>
        </div>
    );
}
