"use client";

import { useEffect, useState, type FormEvent } from "react";

type Account = { id: string; username: string; name: string; active: number };
const field = "mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-normal dark:border-navy-600 dark:bg-navy-900";
const button = "rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:border-teal-600 disabled:opacity-50 dark:border-navy-600";

export default function AccessPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [resetId, setResetId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/access", { signal: controller.signal }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (!controller.signal.aborted) setAccounts(data.accounts);
    }).catch((error) => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, []);

  async function update(method: "POST" | "PATCH", body: object, message: string) {
    if (pending) return false;
    setPending(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/access", {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setAccounts(result.accounts);
      setStatus(message);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update access.");
      return false;
    } finally {
      setPending(false);
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await update("POST", Object.fromEntries(new FormData(form)), "Staff account created.")) form.reset();
  }

  async function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await update("PATCH", { id: resetId, password: new FormData(event.currentTarget).get("password") },
      "Password changed and existing sessions ended.")) setResetId("");
  }

  return (
    <section className="mx-auto max-w-5xl space-y-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Staff access</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Create accounts for this pharmacy and revoke access when staff leave.</p>
      </header>
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {status && <p role="status" className="rounded-lg bg-teal-50 p-3 text-sm text-teal-900">{status}</p>}
      <form method="post" onSubmit={create} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-navy-700 dark:bg-navy-800">
        <h2 className="font-semibold">Create staff account</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="text-sm font-semibold">Name
            <input name="name" required maxLength={100} className={field} />
          </label>
          <label className="text-sm font-semibold">User ID
            <input name="username" required minLength={3} maxLength={80} autoCapitalize="none" className={field} />
          </label>
          <label className="text-sm font-semibold">Password
            <input name="password" type="password" required minLength={14} maxLength={256} autoComplete="new-password" className={field} />
          </label>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">Use at least 14 characters and share the password privately with the staff member.</p>
        <button disabled={pending} className="w-fit rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50">Create account</button>
      </form>

      <section className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-navy-700 dark:border-navy-700 dark:bg-navy-800">
        <h2 className="p-5 font-semibold">Staff accounts</h2>
        {!accounts.length && <p className="p-5 text-sm text-slate-600 dark:text-slate-300">No staff accounts yet.</p>}
        {accounts.map((account) => (
          <div key={account.id} className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold">{account.name}</p>
                <p className="text-sm text-slate-600 dark:text-slate-300">{account.username} · {account.active ? "Active" : "Disabled"}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={pending} className={button} onClick={() => setResetId(account.id)}>Reset password</button>
                <button type="button" disabled={pending} className={button} onClick={() => update("PATCH",
                  { id: account.id, active: !account.active }, account.active ? "Account disabled and sessions ended." : "Account enabled.")}>
                  {account.active ? "Disable account" : "Enable account"}
                </button>
              </div>
            </div>
            {resetId === account.id && <form method="post" className="mt-4 flex flex-wrap items-end gap-2" onSubmit={reset}>
              <label className="text-sm font-semibold">New password for {account.name}
                <input name="password" type="password" required minLength={14} maxLength={256} autoComplete="new-password" className={field} />
              </label>
              <button disabled={pending} className={button}>Save password</button>
              <button type="button" className={button} onClick={() => setResetId("")}>Cancel</button>
            </form>}
          </div>
        ))}
      </section>
    </section>
  );
}
