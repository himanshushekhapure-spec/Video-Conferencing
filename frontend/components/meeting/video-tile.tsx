"use client";

import { memo, useEffect, useRef, type RefObject } from "react";
import { MicOff, VideoOff } from "lucide-react";

export type VideoTileProps = {
  videoRef?: RefObject<HTMLVideoElement | null>;
  stream?: MediaStream | null;
  label: string;
  /** Show mic-muted icon in label bar */
  muted?: boolean;
  isLocal?: boolean;
  cameraOff?: boolean;
  /** For remote peers: whether they turned off their camera */
  remoteCameraOff?: boolean;
  aspectRatio?: "16/9" | "fill";
  className?: string;
  isSpeaking?: boolean;
};

/** Derive initials from a display name (e.g. "David Chen" → "DC", "Guest" → "G") */
function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** HSL color from name string — deterministic, visually distinct */
function nameToColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 45%, 32%)`;
}

function VideoTileInner({
  videoRef,
  stream,
  label,
  muted = false,
  isLocal = false,
  cameraOff = false,
  remoteCameraOff = false,
  aspectRatio = "16/9",
  className = "",
  isSpeaking = false,
}: VideoTileProps) {
  const internalRef = useRef<HTMLVideoElement>(null);
  const effectiveRef = videoRef ?? internalRef;

  useEffect(() => {
    const el = effectiveRef.current;
    if (!el || !stream) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
      el.play().catch(() => { });
    }
  }, [stream, effectiveRef]);

  const showCameraOff = isLocal ? cameraOff : remoteCameraOff;
  const initials = getInitials(label);
  const avatarBg = nameToColor(label);

  return (
    <div
      className={[
        "relative min-h-0 min-w-0 overflow-hidden rounded-2xl bg-[#1a1a1e] shadow-lg",
        "transition-all duration-200",
        aspectRatio === "16/9" ? "aspect-video w-full" : "w-full h-full",
        isSpeaking
          ? "ring-[3px] ring-[#00c853] ring-offset-0 shadow-[0_0_0_3px_rgba(0,200,83,0.35)]"
          : "ring-0",
        className,
      ].join(" ")}
    >
      {/* Video element */}
      <video
        ref={effectiveRef}
        autoPlay
        playsInline
        muted={isLocal}
        className={[
          "absolute inset-0 w-full h-full object-cover transition-opacity duration-300",
          showCameraOff ? "opacity-0" : "opacity-100",
        ].join(" ")}
        style={isLocal ? { transform: "scaleX(-1)" } : { background: "#0a0a0a" }}
      />

      {/* Camera-off avatar overlay — shown for both local and remote */}
      {showCameraOff && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-3"
          style={{ background: avatarBg }}
        >
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-black/30 text-2xl font-bold text-white select-none shadow-inner">
            {initials}
          </div>
          <span className="text-xs font-medium text-white/60">{label}</span>
        </div>
      )}

      {/* Speaking top-bar indicator */}
      {isSpeaking && (
        <div className="absolute top-0 inset-x-0 h-[3px] bg-[#00c853] rounded-t-2xl" />
      )}

      {/* Speaking mic icon (top-right) */}
      {isSpeaking && (
        <div className="absolute top-2.5 right-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#00c853]">
          <svg viewBox="0 0 24 24" fill="white" className="size-3.5">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm-1-9c0-.55.45-1 1-1s1 .45 1 1v6c0 .55-.45 1-1 1s-1-.45-1-1V5zm6 6c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
          </svg>
        </div>
      )}

      {/* Name / mic label — bottom-left pill */}
      <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm max-w-[70%]">
        {muted ? (
          <MicOff className="size-3 shrink-0 text-red-400" />
        ) : (
          <svg viewBox="0 0 24 24" fill="currentColor" className="size-3 shrink-0 text-white/80">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm-1-9c0-.55.45-1 1-1s1 .45 1 1v6c0 .55-.45 1-1 1s-1-.45-1-1V5zm6 6c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
          </svg>
        )}
        <span className="truncate">{label}</span>
      </div>

      {/* Camera-off icon badge (only when NOT showing full avatar overlay) */}
      {!showCameraOff && muted && (
        <div className="absolute bottom-2.5 right-2.5">
          <VideoOff className="size-3.5 text-red-400 drop-shadow" />
        </div>
      )}
    </div>
  );
}

export const VideoTile = memo(VideoTileInner);
