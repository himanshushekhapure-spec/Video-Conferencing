"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
    X,
    FileText,
    ArrowLeft,
    Calendar,
    Hash,
    Loader2,
    AlertCircle,
    ChevronRight,
} from "lucide-react";
import { getTranscripts, getTranscriptById, type TranscriptRecord } from "@/lib/api";

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function formatDate(iso: string) {
    try {
        return new Date(iso).toLocaleString("en-US", {
            dateStyle: "medium",
            timeStyle: "short",
        });
    } catch {
        return iso;
    }
}

function formatShortDate(iso: string) {
    try {
        return new Date(iso).toLocaleDateString("en-US", {
            year: "numeric",
            month: "short",
            day: "numeric",
        });
    } catch {
        return iso;
    }
}

interface ParsedLine {
    isHost: boolean;
    isGuest: boolean;
    speaker: "Host" | "Guest" | null;
    text: string;
}

function parseTranscriptLine(raw: string): ParsedLine {
    const line = raw.trim();
    const isHost = line.startsWith("Host:");
    const isGuest = line.startsWith("Guest:");
    const speaker = isHost ? "Host" : isGuest ? "Guest" : null;
    const text = speaker ? line.slice(speaker.length + 1).trim() : line;
    return { isHost, isGuest, speaker, text };
}

// ─────────────────────────────────────────────────────────────────────────────
// TranscriptCard — clickable row in the list
// ─────────────────────────────────────────────────────────────────────────────

interface TranscriptCardProps {
    record: TranscriptRecord;
    onClick: () => void;
}

export function TranscriptCard({ record, onClick }: TranscriptCardProps) {
    const lineCount = record.transcript
        .split("\n")
        .filter((l) => l.trim()).length;

    return (
        <button
            type="button"
            onClick={onClick}
            className="group flex w-full items-center gap-4 rounded-2xl border border-border bg-card p-4 text-left transition-all duration-200 hover:border-primary/30 hover:bg-primary/5 hover:shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
        >
            {/* Icon */}
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 transition-colors group-hover:bg-primary/20">
                <FileText className="size-5 text-primary" />
            </div>

            {/* Info */}
            <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-card-foreground">{record.meetingName}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Calendar className="size-3" />
                        {formatShortDate(record.createdAt)}
                    </span>
                    <span className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
                        <Hash className="size-3" />
                        {record.meetingId}
                    </span>
                </div>
            </div>

            {/* Meta */}
            <div className="flex shrink-0 flex-col items-end gap-1.5">
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                    {lineCount} line{lineCount !== 1 ? "s" : ""}
                </span>
                <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </div>
        </button>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// TranscriptList — fetches and shows all transcripts
// ─────────────────────────────────────────────────────────────────────────────

interface TranscriptListProps {
    onSelect: (record: TranscriptRecord) => void;
}

export function TranscriptList({ onSelect }: TranscriptListProps) {
    const [records, setRecords] = useState<TranscriptRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        setLoading(true);
        setError(null);
        getTranscripts()
            .then((data) => setRecords(data))
            .catch((e) => setError((e as Error).message ?? "Failed to load transcripts"))
            .finally(() => setLoading(false));
    }, []);

    if (loading) {
        return (
            <div className="flex flex-1 items-center justify-center py-16">
                <Loader2 className="size-6 animate-spin text-primary" />
                <span className="ml-2 text-sm text-muted-foreground">Loading transcripts…</span>
            </div>
        );
    }

    if (error) {
        return (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
                <AlertCircle className="size-8 text-destructive" />
                <p className="text-sm font-medium text-destructive">{error}</p>
            </div>
        );
    }

    if (records.length === 0) {
        return (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
                <div className="flex size-16 items-center justify-center rounded-full bg-primary/10">
                    <FileText className="size-7 text-primary" />
                </div>
                <p className="font-medium text-card-foreground">No past transcripts available</p>
                <p className="max-w-xs text-sm text-muted-foreground">
                    Transcripts are saved automatically when you leave a meeting with speech recognition active.
                </p>
            </div>
        );
    }

    return (
        <div className="flex-1 overflow-y-auto">
            <div className="space-y-3 p-6">
                {records.map((r) => (
                    <TranscriptCard key={r.id} record={r} onClick={() => onSelect(r)} />
                ))}
            </div>
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// TranscriptViewer — full transcript detail with speech bubbles
// ─────────────────────────────────────────────────────────────────────────────

interface TranscriptViewerProps {
    recordId: string;
    onBack: () => void;
}

export function TranscriptViewer({ recordId, onBack }: TranscriptViewerProps) {
    const [record, setRecord] = useState<TranscriptRecord | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const bottomRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setLoading(true);
        setError(null);
        getTranscriptById(recordId)
            .then((data) => {
                setRecord(data);
                // Scroll to top on load
                setTimeout(() => {
                    bottomRef.current?.parentElement?.scrollTo({ top: 0 });
                }, 50);
            })
            .catch((e) => setError((e as Error).message ?? "Failed to load transcript"))
            .finally(() => setLoading(false));
    }, [recordId]);

    if (loading) {
        return (
            <div className="flex flex-1 items-center justify-center py-16">
                <Loader2 className="size-6 animate-spin text-primary" />
                <span className="ml-2 text-sm text-muted-foreground">Loading…</span>
            </div>
        );
    }

    if (error || !record) {
        return (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
                <AlertCircle className="size-8 text-destructive" />
                <p className="text-sm text-destructive">{error ?? "Transcript not found"}</p>
                <button
                    type="button"
                    onClick={onBack}
                    className="mt-2 rounded-lg bg-primary/10 px-4 py-2 text-sm font-medium text-primary transition hover:bg-primary/20"
                >
                    Go back
                </button>
            </div>
        );
    }

    const lines = record.transcript
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map(parseTranscriptLine);

    const hostCount = lines.filter((l) => l.isHost).length;
    const guestCount = lines.filter((l) => l.isGuest).length;

    return (
        <>
            {/* Sub-header: meeting info + stats */}
            <div className="shrink-0 border-b border-border bg-muted/30 px-6 py-4">
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={onBack}
                        className="mr-1 flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-muted-foreground transition hover:bg-muted hover:text-card-foreground"
                    >
                        <ArrowLeft className="size-4" />
                        Back
                    </button>
                    <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-card-foreground">{record.meetingName}</p>
                        <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                            {record.meetingId} · {formatDate(record.createdAt)}
                        </p>
                    </div>
                </div>
                {/* Stats bar */}
                <div className="mt-3 flex gap-4">
                    <div className="flex items-center gap-1.5">
                        <span className="flex size-5 items-center justify-center rounded-full bg-blue-600 text-[9px] font-bold text-white">H</span>
                        <span className="text-xs text-muted-foreground">Host · {hostCount} line{hostCount !== 1 ? "s" : ""}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <span className="flex size-5 items-center justify-center rounded-full bg-emerald-600 text-[9px] font-bold text-white">G</span>
                        <span className="text-xs text-muted-foreground">Guest · {guestCount} line{guestCount !== 1 ? "s" : ""}</span>
                    </div>
                </div>
            </div>

            {/* Chat bubbles */}
            <div className="flex-1 overflow-y-auto px-6 py-5">
                {lines.length === 0 ? (
                    <p className="text-center text-sm text-muted-foreground">No transcript content.</p>
                ) : (
                    <div className="space-y-3">
                        {lines.map((line, i) => (
                            <div
                                key={i}
                                className={`flex items-end gap-2.5 ${line.isGuest ? "flex-row-reverse" : "flex-row"}`}
                            >
                                {/* Avatar */}
                                <div
                                    className={[
                                        "flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white",
                                        line.isHost
                                            ? "bg-blue-600"
                                            : line.isGuest
                                                ? "bg-emerald-600"
                                                : "bg-neutral-500",
                                    ].join(" ")}
                                >
                                    {line.isHost ? "H" : line.isGuest ? "G" : "?"}
                                </div>

                                {/* Bubble */}
                                <div
                                    className={[
                                        "relative max-w-[75%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-sm",
                                        line.isHost
                                            ? "rounded-bl-sm bg-blue-600/15 text-card-foreground ring-1 ring-blue-600/20"
                                            : line.isGuest
                                                ? "rounded-br-sm bg-emerald-600/15 text-card-foreground ring-1 ring-emerald-600/20"
                                                : "bg-muted text-card-foreground",
                                    ].join(" ")}
                                >
                                    {line.speaker && (
                                        <span
                                            className={[
                                                "mb-0.5 block text-[10px] font-semibold uppercase tracking-widest",
                                                line.isHost ? "text-blue-500" : "text-emerald-500",
                                            ].join(" ")}
                                        >
                                            {line.speaker}
                                        </span>
                                    )}
                                    {line.text}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
                <div ref={bottomRef} className="h-4" />
            </div>
        </>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// TranscriptBrowserModal — full two-screen (list → detail) modal
// ─────────────────────────────────────────────────────────────────────────────

interface TranscriptBrowserModalProps {
    open: boolean;
    onClose: () => void;
}

export function TranscriptBrowserModal({ open, onClose }: TranscriptBrowserModalProps) {
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [selectedRecord, setSelectedRecord] = useState<TranscriptRecord | null>(null);

    // Close on Escape
    useEffect(() => {
        if (!open) return;
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape") {
                if (selectedId) {
                    setSelectedId(null);
                    setSelectedRecord(null);
                } else {
                    onClose();
                }
            }
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [open, selectedId, onClose]);

    // Prevent body scroll while modal is open
    useEffect(() => {
        if (open) {
            document.body.style.overflow = "hidden";
        } else {
            document.body.style.overflow = "";
        }
        return () => { document.body.style.overflow = ""; };
    }, [open]);

    const handleSelect = useCallback((record: TranscriptRecord) => {
        setSelectedRecord(record);
        setSelectedId(record.id);
    }, []);

    const handleBack = useCallback(() => {
        setSelectedId(null);
        setSelectedRecord(null);
    }, []);

    if (!open) return null;

    void selectedRecord; // used for optimistic display if needed

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8"
            role="dialog"
            aria-modal="true"
            aria-label="Past Meeting Transcripts"
            style={{ backgroundColor: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)" }}
            onClick={onClose}
        >
            <div
                className="flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
                style={{ maxHeight: "88vh", minHeight: "520px" }}
                onClick={(e) => e.stopPropagation()}
            >
                {/* ── Modal Header ── */}
                <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
                    <div className="flex items-center gap-3">
                        <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10">
                            <FileText className="size-5 text-primary" />
                        </div>
                        <div>
                            <h2 className="text-base font-semibold text-card-foreground">
                                Past Meeting Transcripts
                            </h2>
                            <p className="text-xs text-muted-foreground">
                                {selectedId ? "Transcript details" : "Click a meeting to view its transcript"}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        className="rounded-full p-2 text-muted-foreground transition hover:bg-muted hover:text-card-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    >
                        <X className="size-5" />
                    </button>
                </div>

                {/* ── Body: list or viewer ── */}
                {selectedId ? (
                    <TranscriptViewer recordId={selectedId} onBack={handleBack} />
                ) : (
                    <TranscriptList onSelect={handleSelect} />
                )}
            </div>
        </div>
    );
}
