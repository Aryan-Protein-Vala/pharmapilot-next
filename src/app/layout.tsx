import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "PharmaPilot · Pharmacy workspace",
  description:
    "Pharmacy point of sale, batch inventory, purchases, compliance registers and accounts.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `
          try {
            const saved = localStorage.getItem("pharmapilot_theme");
            const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
            document.documentElement.dataset.theme = dark ? "dark" : "light";
            document.documentElement.classList.toggle("dark", dark);
          } catch {}
        ` }} />
      </head>
      <body className="font-sans antialiased text-slate-900 bg-slate-50 dark:bg-navy-900 dark:text-slate-100 min-h-screen">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
