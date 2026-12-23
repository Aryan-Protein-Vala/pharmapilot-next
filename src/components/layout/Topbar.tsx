"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  Sun,
  Moon,
  Clock,
  Menu,
  Settings,
  LogOut,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface TopbarProps {
  storeName?: string;
  role?: "admin" | "staff" | "local";
  onToggleSidebar?: () => void;
  isSidebarExpanded?: boolean;
  menuButton?: React.Ref<HTMLButtonElement>;
}

export function Topbar({
  storeName,
  role,
  onToggleSidebar,
  isSidebarExpanded = false,
  menuButton,
}: TopbarProps) {
  const [mounted, setMounted] = useState(false);
  const [currentTime, setCurrentTime] = useState<string>("");
  const [currentDate, setCurrentDate] = useState<string>("");
  const [isDark, setIsDark] = useState<boolean>(false);

  // Initialize clock and theme once mounted on client
  useEffect(() => {
    setMounted(true);

    const updateClock = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString("en-IN", {
          hour12: false,
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
      setCurrentDate(
        now.toLocaleDateString("en-IN", {
          day: "2-digit",
          timeZone: "Asia/Kolkata",
          month: "short",
          year: "numeric",
        })
      );
    };

    updateClock();
    const interval = setInterval(updateClock, 1000);

    // Initial theme check
    const savedTheme = localStorage.getItem("pharmapilot_theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDarkInitial = savedTheme === "dark" || (!savedTheme && prefersDark);

    if (isDarkInitial) {
      document.documentElement.classList.add("dark");
      document.documentElement.setAttribute("data-theme", "dark");
      setIsDark(true);
    } else {
      document.documentElement.classList.remove("dark");
      document.documentElement.setAttribute("data-theme", "light");
      setIsDark(false);
    }

    return () => clearInterval(interval);
  }, []);

  async function logout() {
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      window.location.replace("/login");
    } catch {
      window.alert("Could not sign out. Try again.");
    }
  }

  const toggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);

    if (nextDark) {
      document.documentElement.classList.add("dark");
      document.documentElement.setAttribute("data-theme", "dark");
      localStorage.setItem("pharmapilot_theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      document.documentElement.setAttribute("data-theme", "light");
      localStorage.setItem("pharmapilot_theme", "light");
    }
  };

  return (
    <header className="app-topbar border-b border-slate-200 dark:border-navy-800 bg-white dark:bg-navy-900 px-4 h-14 flex items-center justify-between shrink-0 select-none">
      {/* Store Identity & Branch */}
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        {onToggleSidebar && (
          <button
            type="button"
            ref={menuButton}
            onClick={onToggleSidebar}
            className={cn(
              "navigation-drawer-control grid h-[44px] w-[44px] shrink-0 place-items-center rounded-lg text-slate-500 hover:text-navy-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors focus-visible:outline focus-visible:outline-teal-600",
              isSidebarExpanded && "text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/40"
            )}
            aria-controls="workspace-navigation"
            aria-expanded={isSidebarExpanded}
            aria-label="Open navigation menu"
          >
            <Menu className="w-5 h-5 stroke-[2]" aria-hidden="true" />
          </button>
        )}
        <div className="flex min-w-0 flex-col">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-sm font-bold text-navy-900 dark:text-slate-100 tracking-tight leading-none">
              {storeName || "PharmaPilot"}
            </h1>
          </div>
          <span className="truncate text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Pharmacy workspace
          </span>
        </div>
      </div>

      {/* Right Side: Local DB Status, Live System Clock, Settings Link, Dark/Light Mode Toggle */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
        {/* Live System Clock */}
        <div className="hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-md bg-slate-50 dark:bg-navy-800 border border-slate-200 dark:border-navy-700 text-navy-900 dark:text-slate-200 text-xs font-medium">
          <Clock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 stroke-[2]" />
          <div className="flex items-baseline gap-1.5 font-mono tabular-nums text-[11px]">
            <span>{mounted ? currentTime : "--:--:--"}</span>
            <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">·</span>
            <span className="text-slate-500 dark:text-slate-400 hidden sm:inline">{mounted ? currentDate : "---"}</span>
          </div>
        </div>

        {/* Settings Navigation Link */}
        {(role === "admin" || role === "local") && <Link prefetch={false}
          href="/settings"
          className="p-2 rounded-md border border-slate-200 dark:border-navy-700 bg-slate-50 dark:bg-navy-800 text-slate-600 dark:text-slate-300 hover:text-navy-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-navy-700 transition-colors"
          title="Store Settings & Pharmacy Identity"
          aria-label="Store Settings"
        >
          <Settings className="w-4 h-4 stroke-[2]" />
        </Link>}

        {(role === "admin" || role === "staff") && (
          <button type="button" onClick={logout} title="Sign out" aria-label="Sign out" className="rounded-md border border-slate-200 p-2 hover:bg-slate-100 dark:border-navy-700 dark:hover:bg-navy-800">
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        {/* Theme Toggle Button */}
        <button
          onClick={toggleTheme}
          className="p-2 rounded-md border border-slate-200 dark:border-navy-700 bg-slate-50 dark:bg-navy-800 text-slate-600 dark:text-slate-300 hover:text-navy-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-navy-700 transition-colors"
          title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
          aria-label={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
        >
          {mounted && isDark ? (
            <Sun className="w-4 h-4 stroke-[2] text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 stroke-[2] text-slate-600 dark:text-slate-300" />
          )}
        </button>
      </div>
    </header>
  );
}
