"use client";

import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { hasStoreIdentity, type StoreProfile } from "@/lib/store-profile";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { ToastProvider, ToastContainer } from "@/components/ui/Toast";

const hoverNavigation = "(min-width: 1024px) and (hover: hover) and (pointer: fine)";

const StoreContext = createContext<StoreProfile | null | undefined>(undefined);

export function useStoreProfile() {
  return useContext(StoreContext);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const standalone = pathname === '/login' || pathname === '/platform';
  const [profile, setProfile] = useState<StoreProfile | null>();
  const [role, setRole] = useState<"admin" | "staff" | "local">();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const activePath = useRef(pathname);

  useEffect(() => {
    const screen = window.matchMedia(hoverNavigation);
    const closeForDesktop = () => { if (screen.matches) setDrawerOpen(false); };
    screen.addEventListener("change", closeForDesktop);
    return () => screen.removeEventListener("change", closeForDesktop);
  }, []);

  useEffect(() => {
    if (activePath.current !== pathname) {
      setDrawerOpen(false);
      activePath.current = pathname;
    }
  }, [pathname]);

  useEffect(() => {
    if (standalone) return;
    let identity: string | undefined;
    let session: AbortController | undefined;
    const checkSession = () => {
      session?.abort();
      session = new AbortController();
      const { signal } = session;
      fetch("/api/auth/session", { signal })
        .then(async (result) => {
          if (result.status === 401) return window.location.replace("/login");
          if (!result.ok) return;
          const account = await result.json();
          if (signal.aborted) return;
          const next = JSON.stringify([account.pharmacyId, account.username, account.role]);
          if (identity && identity !== next) return window.location.reload();
          identity = next;
          setRole(account.role);
        }).catch(() => {});
    };
    checkSession();
    window.addEventListener("focus", checkSession);
    return () => {
      session?.abort();
      window.removeEventListener("focus", checkSession);
    };
  }, [standalone]);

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
  }, [standalone]);

  function closeDrawer() {
    if (!drawerOpen) return;
    setDrawerOpen(false);
    requestAnimationFrame(() => menuButton.current?.focus());
  }

  if (standalone) return children;

  return (
    <ToastProvider>
      <StoreContext.Provider value={profile}>
      <div className="app-shell">
        <Sidebar role={role} drawerOpen={drawerOpen} onClose={closeDrawer} />
        {drawerOpen && <div aria-hidden="true" className="navigation-backdrop fixed inset-0 z-40 bg-slate-950/50" onClick={closeDrawer} />}
        <div className="page-workspace" inert={drawerOpen}>
          <a href="#workspace-main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-2 focus:z-[70] focus:rounded-md focus:bg-white focus:p-2 focus:text-slate-900">Skip to workspace</a>
          <Topbar role={role} storeName={profile?.name} menuButton={menuButton} onToggleSidebar={() => setDrawerOpen(true)} isSidebarExpanded={drawerOpen} />
          <main id="workspace-main" className="flex-1 overflow-y-auto p-3 sm:p-5 lg:p-7">
            {pathname !== "/settings" && role !== "staff" && profile && !hasStoreIdentity(profile) && (
              <aside className="mx-auto mb-4 flex max-w-7xl flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900 dark:border-teal-800 dark:bg-teal-950 dark:text-teal-100">
                <span>Set up your pharmacy name, address, and state before posting bills.</span>
                <Link prefetch={false} href="/settings" className="rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800">Set up store</Link>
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
