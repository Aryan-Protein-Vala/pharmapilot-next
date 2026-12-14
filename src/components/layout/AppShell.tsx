"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { hasStoreIdentity, type StoreProfile } from "@/lib/store-profile";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { ToastProvider, ToastContainer } from "@/components/ui/Toast";

const desktop = "(min-width: 1024px)";

const StoreContext = createContext<StoreProfile | null | undefined>(undefined);

export function useStoreProfile() {
  return useContext(StoreContext);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const standalone = pathname === '/login' || pathname === '/platform';
  const [profile, setProfile] = useState<StoreProfile | null>();
  const [role, setRole] = useState<"admin" | "staff" | "local">();
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const screen = window.matchMedia(desktop);
    const sync = () => setExpanded(screen.matches && localStorage.getItem("pharmapilot_rail_pinned") !== "false");
    sync();
    screen.addEventListener("change", sync);
    return () => screen.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (standalone) return;
    const session = new AbortController();
    fetch("/api/auth/session", { signal: session.signal })
      .then(async (result) => {
        if (result.status === 401) window.location.replace("/login");
        else if (result.ok) setRole((await result.json()).role);
      }).catch(() => {});
    return () => session.abort();
  }, [pathname, standalone]);

  useEffect(() => {
    if (standalone) return;
    let controller: AbortController | undefined;
    const refresh = async () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const response = await fetch("/api/settings", { signal });
        if (!response.ok) throw new Error("Store settings unavailable.");
        const { profile } = await response.json();
        if (!signal.aborted) setProfile(profile);
      } catch {
        if (!signal.aborted) setProfile(null);
      }
    };
    void refresh();
    window.addEventListener("pharmapilot_settings_updated", refresh);
    return () => {
      controller?.abort();
      window.removeEventListener("pharmapilot_settings_updated", refresh);
    };
  }, [pathname, standalone]);

  function toggleNavigation() {
    const next = !expanded;
    setExpanded(next);
    if (window.matchMedia(desktop).matches) localStorage.setItem("pharmapilot_rail_pinned", String(next));
  }

  function closeMobileNavigation() {
    if (!window.matchMedia(desktop).matches) setExpanded(false);
  }

  if (standalone) return children;

  return (
    <ToastProvider>
      <StoreContext.Provider value={profile}>
      <div className={`app-shell ${expanded ? "rail-pinned" : ""}`}>
        <a href="#workspace-main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-2 focus:z-[70] focus:rounded-md focus:bg-white focus:p-2 focus:text-slate-900">Skip to workspace</a>
        <Sidebar role={role} expanded={expanded} onNavigate={closeMobileNavigation} />
        {expanded && <button type="button" aria-label="Close navigation" className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden" onClick={closeMobileNavigation} />}
        <div className="page-workspace">
          <Topbar role={role} storeName={profile?.name} onToggleSidebar={toggleNavigation} isSidebarExpanded={expanded} />
          <main id="workspace-main" className="flex-1 overflow-y-auto p-3 sm:p-5 lg:p-7">
            {pathname !== "/settings" && role !== "staff" && profile && !hasStoreIdentity(profile) && (
              <aside className="mx-auto mb-4 flex max-w-7xl flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900 dark:border-teal-800 dark:bg-teal-950 dark:text-teal-100">
                <span>Set up your pharmacy name, address, and state before posting bills.</span>
                <Link href="/settings" className="rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800">Set up store</Link>
              </aside>
            )}
            {children}
          </main>
        </div>
        <ToastContainer />
      </div>
      </StoreContext.Provider>
    </ToastProvider>
  );
}
