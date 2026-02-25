"use client";

import { Bell, HelpCircle, Settings, User } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

function formatTime(date: Date) {
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function DashboardNavbar() {
  const [time, setTime] = useState(() => formatTime(new Date()));

  useEffect(() => {
    const interval = setInterval(() => {
      setTime(formatTime(new Date()));
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <header
      className="sticky top-0 z-50 flex items-center justify-between border-b border-border bg-white px-4 py-3 sm:px-6 lg:px-8"
      role="banner"
    >
      {/* Left: Logo */}
      <Link
        href="/dashboard"
        className="text-xl font-semibold text-card-foreground transition-opacity hover:opacity-80"
      >
        Cognify Meet
      </Link>

      {/* Right: Actions */}
      <nav className="flex items-center gap-2 sm:gap-4" aria-label="Dashboard actions">
        <span className="text-sm font-medium tabular-nums text-muted-foreground">
          {time}
        </span>

        <button
          type="button"
          className="rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
          aria-label="Help"
        >
          <HelpCircle className="size-5" />
        </button>

        <button
          type="button"
          className="rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
          aria-label="Notifications"
        >
          <Bell className="size-5" />
        </button>

        <button
          type="button"
          className="rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
          aria-label="Settings"
        >
          <Settings className="size-5" />
        </button>

        <button
          type="button"
          className="flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary transition-colors hover:bg-primary/20"
          aria-label="User menu"
        >
          <User className="size-5" />
        </button>
      </nav>
    </header>
  );
}
