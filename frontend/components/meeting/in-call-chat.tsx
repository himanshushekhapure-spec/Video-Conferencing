"use client";

import { useState, useRef, useEffect } from "react";
import { X, Send } from "lucide-react";

export type ChatMessage = {
  id: string;
  userId: string;
  username: string;
  text: string;
  time: string;
  isOwn?: boolean;
};

type InCallChatProps = {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  onSend: (text: string) => void;
  currentUsername: string;
  /** Called when panel stops being visible (to reset unread count externally) */
  onOpened?: () => void;
};

export function InCallChat({ open, onClose, messages, onSend, currentUsername, onOpened }: InCallChatProps) {
  const [input, setInput] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-scroll on new messages
  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open]);

  // Focus input when panel opens, notify parent
  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 80);
      onOpened?.();
    }
  }, [open, onOpened]);

  const handleSend = () => {
    const t = input.trim();
    if (!t) return;
    onSend(t);
    setInput("");
    inputRef.current?.focus();
  };

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    } catch {
      return "";
    }
  };

  if (!open) return null;

  return (
    <div className="flex h-full w-80 flex-shrink-0 flex-col border-l border-white/5 bg-[#1e2022]">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-white/5 px-4 py-3.5">
        <h3 className="text-sm font-semibold text-white">In-call messages</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="rounded-full p-1.5 text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="size-4" />
        </button>
      </div>

      {/* Message list */}
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {/* Date divider */}
        {messages.length > 0 && (
          <div className="mb-4 flex items-center gap-2">
            <div className="h-px flex-1 bg-white/5" />
            <span className="text-[10px] font-medium uppercase tracking-wider text-neutral-500">Today</span>
            <div className="h-px flex-1 bg-white/5" />
          </div>
        )}

        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/5">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="size-6 text-neutral-500">
                <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 01.865-.501 48.172 48.172 0 003.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0012 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z" />
              </svg>
            </div>
            <p className="text-sm text-neutral-500">No messages yet</p>
            <p className="text-xs text-neutral-600">Say hi! 👋</p>
          </div>
        )}

        <div className="space-y-3">
          {messages.map((m, idx) => {
            const showName = !m.isOwn && (idx === 0 || messages[idx - 1].userId !== m.userId);
            return (
              <div key={m.id} className={`flex flex-col ${m.isOwn ? "items-end" : "items-start"}`}>
                {/* Sender name (only for first consecutive message from same person) */}
                {showName && (
                  <span className="mb-1 ml-1 text-[11px] font-semibold text-neutral-400">{m.username}</span>
                )}
                <div className={`flex items-end gap-1.5 ${m.isOwn ? "flex-row-reverse" : "flex-row"}`}>
                  {/* Bubble */}
                  <div
                    className={[
                      "max-w-[220px] rounded-2xl px-3.5 py-2 text-sm leading-relaxed",
                      m.isOwn
                        ? "rounded-br-sm bg-[#1a6b3c] text-white"
                        : "rounded-bl-sm bg-[#2a2d30] text-neutral-100",
                    ].join(" ")}
                  >
                    {m.text}
                  </div>
                </div>
                {/* Timestamp */}
                <span className={`mt-0.5 text-[10px] text-neutral-600 ${m.isOwn ? "mr-1" : "ml-1"}`}>
                  {m.isOwn ? "You · " : ""}{formatTime(m.time)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Input bar */}
      <div className="shrink-0 border-t border-white/5 p-3">
        <div className="flex items-center gap-2 rounded-full bg-white/5 px-4 pr-1.5 py-1.5 focus-within:ring-1 focus-within:ring-white/20">
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && handleSend()}
            placeholder="Send a message"
            className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-neutral-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSend}
            disabled={!input.trim()}
            aria-label="Send"
            className={[
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors",
              input.trim()
                ? "bg-emerald-600 text-white hover:bg-emerald-500"
                : "bg-white/5 text-neutral-600 cursor-not-allowed",
            ].join(" ")}
          >
            <Send className="size-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
