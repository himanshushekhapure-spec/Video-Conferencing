"use client";

import { logout } from "@/lib/api";
import { Bell, HelpCircle, LogOut, Settings, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

function formatTime(date: Date) {
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function DashboardNavbar() {
  const router = useRouter();
  const [time, setTime] = useState("");
  const [showUserMenu, setShowUserMenu] = useState(false);

  useEffect(() => {
    setTime(formatTime(new Date()));
    const interval = setInterval(() => {
      setTime(formatTime(new Date()));
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // Close menu on outside click
  useEffect(() => {
    if (!showUserMenu) return;
    const close = () => setShowUserMenu(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [showUserMenu]);

  function handleLogout() {
    // logout() clears ALL localStorage (all user-scoped keys) + expires the cookie
    logout();
    router.push("/sign-in");
  }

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
        <span
          className="text-sm font-medium tabular-nums text-muted-foreground"
          suppressHydrationWarning
        >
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

        {/* User menu — click to open dropdown with Logout */}
        <div className="relative">
          <button
            type="button"
            id="user-menu-btn"
            onClick={(e) => { e.stopPropagation(); setShowUserMenu((v) => !v); }}
            className="flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary transition-colors hover:bg-primary/20"
            aria-label="User menu"
            aria-expanded={showUserMenu}
            aria-haspopup="menu"
          >
            <User className="size-5" />
          </button>

          {showUserMenu && (
            <div
              role="menu"
              className="absolute right-0 top-11 z-50 min-w-[160px] rounded-xl border border-border bg-white shadow-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                role="menuitem"
                id="btn-logout"
                onClick={handleLogout}
                className="flex w-full items-center gap-2.5 rounded-xl px-4 py-3 text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
              >
                <LogOut className="size-4" />
                Sign out
              </button>
            </div>
          )}
        </div>
      </nav>
    </header>
  );
}
