"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  Activity, BookOpen, FileCheck, FileSpreadsheet, LayoutDashboard, LibraryBig, Package, Receipt, Settings, Truck, UploadCloud, Users, X,
} from "lucide-react";

const groups = [
  {
    label: "Store",
    items: [
      { label: "Overview", href: "/", icon: LayoutDashboard },
      { label: "POS billing", href: "/pos", icon: Receipt },
      { label: "Inventory", href: "/inventory", icon: Package },
      { label: "Purchases", href: "/purchases", icon: Truck },
      { label: "Medicine catalog", href: "/catalog", icon: LibraryBig },
    ],
  },
  {
    label: "Records",
    items: [
      { label: "Accounts & ledger", href: "/accounts", icon: FileSpreadsheet },
      { label: "Compliance register", href: "/compliance", icon: BookOpen },
      { label: "GST reports", href: "/gst-reports", icon: FileCheck },
    ],
  },
  {
    label: "Setup",
    items: [
      { label: "Marg migration", href: "/import", icon: UploadCloud },
      { label: "Store settings", href: "/settings", icon: Settings },
      { label: "Staff access", href: "/access", icon: Users },
    ],
  },
];

export function Sidebar({ role, drawerOpen, onClose }: { role?: "admin" | "staff" | "local"; drawerOpen: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (drawerOpen) close.current?.focus(); }, [drawerOpen]);

  return (
    <aside id="workspace-navigation" className="left-nav-rail workspace-rail" data-drawer-open={drawerOpen}
      role={drawerOpen ? "dialog" : undefined} aria-modal={drawerOpen || undefined} aria-label={drawerOpen ? "Workspace menu" : undefined}
      onKeyDown={(event) => { if (event.key === "Escape" && drawerOpen) onClose(); }}>
      <div className="workspace-rail-header">
        <Link prefetch={false} href={role === "staff" ? "/pos" : "/"} onClick={onClose} aria-label="PharmaPilot home" className="workspace-brand">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white">
            <Activity aria-hidden="true" size={18} />
          </span>
          <span className="rail-label whitespace-nowrap font-semibold tracking-tight">PharmaPilot</span>
        </Link>
        <button type="button" ref={close} onClick={onClose} className="navigation-drawer-control grid h-[44px] w-[44px] shrink-0 place-items-center rounded-lg text-slate-200 hover:bg-white/10 focus-visible:outline focus-visible:outline-teal-300" aria-label="Close navigation menu"><X size={20} aria-hidden="true" /></button>
      </div>
      <nav aria-label="Main navigation" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-4">
        {groups.filter((group) => group.label === "Store" || role === "admin" || role === "local").map((group) => (
          <div key={group.label} className="space-y-1">
            <p className="rail-label px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">{group.label}</p>
            {group.items.filter((item) => (role !== "staff" || item.href !== "/") && (item.href !== "/access" || role === "admin")).map(({ label, href, icon: Icon }) => {
              const active = pathname === href || (href === "/" && pathname === "/dashboard");
              return (
                <Link prefetch={false} key={href} href={href} onClick={onClose} title={label} aria-label={label}
                  aria-current={active ? "page" : undefined}
                  className="workspace-nav-link rounded-lg font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-300">
                  <Icon size={18} aria-hidden="true" className="shrink-0" />
                  <span className="rail-label truncate">{label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}
