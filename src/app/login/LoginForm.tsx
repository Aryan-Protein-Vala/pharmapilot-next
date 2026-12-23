"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Activity, LockKeyhole } from "lucide-react";

export default function LoginForm({ platform, workspace }: { platform: boolean; workspace: string }) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => setReady(true), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    const fields = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(fields)),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Sign-in is unavailable.");
      }
      window.location.replace("/");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not sign in.");
      setPending(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-[#142335] p-4">
      <section className="w-full max-w-md rounded-2xl bg-white dark:bg-navy-800 p-6 text-slate-900 dark:text-slate-100 shadow-xl sm:p-8">
        <div className="flex items-center gap-2 font-semibold text-teal-800 dark:text-teal-300">
          <Activity size={20} aria-hidden="true" /> PharmaPilot
        </div>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight">{platform ? 'Sign in to PharmaPilot' : 'Sign in to your pharmacy'}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{platform ? 'Pharmacy users sign in with the workspace code issued with their account.' : 'Use the account issued by your workspace admin.'}</p>
        <form method="post" className="mt-5 grid gap-4" onSubmit={submit}>
          {platform && <label className="grid gap-1 text-sm font-semibold">
            Workspace code
            <input name="workspace" defaultValue={workspace} autoCapitalize="none" maxLength={40}
              className="h-11 rounded-lg border border-slate-300 dark:border-navy-600 px-3 font-normal focus:outline-teal-600 dark:bg-navy-900" />
            <span className="text-xs font-normal text-slate-600 dark:text-slate-300">Platform admins leave this blank.</span>
          </label>}
          <label className="grid gap-1 text-sm font-semibold">
            User ID
            <input name="username" autoComplete="username" autoCapitalize="none" required maxLength={80}
              className="h-11 rounded-lg border border-slate-300 dark:border-navy-600 px-3 font-normal focus:outline-teal-600 dark:bg-navy-900" />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Password
            <input name="password" type="password" autoComplete="current-password" required maxLength={256}
              className="h-11 rounded-lg border border-slate-300 dark:border-navy-600 px-3 font-normal focus:outline-teal-600 dark:bg-navy-900" />
          </label>
          {error && <p role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-950 p-3 text-sm text-rose-800 dark:text-rose-200">{error}</p>}
          <button type="submit" disabled={!ready || pending} className="flex h-11 items-center justify-center gap-2 rounded-lg bg-teal-700 font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
            <LockKeyhole size={16} aria-hidden="true" /> {pending ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}
