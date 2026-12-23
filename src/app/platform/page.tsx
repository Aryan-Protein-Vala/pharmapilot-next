'use client';

import { useEffect, useState, type FormEvent } from 'react';

type Pharmacy = { id: string; code: string; name: string; status: 'active' | 'blocked' | 'archived'; account_count: number };
type Account = { id: string; name: string; username: string; role: 'admin' | 'staff'; active: number };
type Reply = { pharmacies?: Pharmacy[]; accounts?: Account[]; created?: { id: string }; error?: string };

const button = 'rounded-lg border border-slate-300 dark:border-navy-600 bg-white dark:bg-navy-800 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-navy-750 disabled:opacity-50';
const primary = 'rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50';
const input = 'w-full rounded-lg border border-slate-300 dark:border-navy-600 px-3 py-2 font-normal dark:bg-navy-900';
const labels = { active: 'Active', blocked: 'Blocked', archived: 'Archived' };

async function platformRequest(method = 'GET', data?: object, pharmacy?: string, signal?: AbortSignal) {
  const response = await fetch(pharmacy ? '/api/platform?pharmacy=' + encodeURIComponent(pharmacy) : '/api/platform', {
    method, signal, headers: { 'Content-Type': 'application/json' }, body: data ? JSON.stringify(data) : undefined,
  });
  if (response.status === 401) window.location.replace('/login');
  const result: Reply = await response.json();
  if (!response.ok) throw new Error(result.error || 'The request could not be completed.');
  return result;
}

export default function PlatformPage() {
  const [pharmacies, setPharmacies] = useState<Pharmacy[]>();
  const [selectedId, setSelectedId] = useState('');
  const [accounts, setAccounts] = useState<Account[]>();
  const [search, setSearch] = useState('');
  const [resetId, setResetId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const selected = pharmacies?.find((pharmacy) => pharmacy.id === selectedId);
  const visible = pharmacies?.filter(({ code, name }) => (name + ' ' + code).toLowerCase().includes(search.trim().toLowerCase()));

  useEffect(() => {
    const controller = new AbortController();
    platformRequest('GET', undefined, undefined, controller.signal)
      .then(({ pharmacies }) => setPharmacies(pharmacies))
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    platformRequest('GET', undefined, selectedId, controller.signal)
      .then(({ accounts }) => setAccounts(accounts))
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [selectedId]);

  function select(id: string) {
    if (id === selectedId) return;
    setAccounts(undefined);
    setResetId('');
    setSelectedId(id);
  }

  async function update(method: 'POST' | 'PATCH', data: object, message: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await platformRequest(method, data);
      if (result.pharmacies) setPharmacies(result.pharmacies);
      if (result.accounts) setAccounts(result.accounts);
      if (result.created) select(result.created.id);
      setNotice(message);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The request could not be completed.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    void update('POST', Object.fromEntries(new FormData(form)), 'Pharmacy and owner account created.').then((saved) => {
      if (saved) form.reset();
    });
  }

  async function logout() {
    setError('');
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Could not sign out. Try again.');
      window.location.replace('/login');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not sign out.');
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-navy-950 text-slate-900 dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-navy-700 bg-white dark:bg-navy-800">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <span className="font-semibold text-teal-800 dark:text-teal-300">PharmaPilot</span>
          <button className={button} onClick={() => void logout()}>Sign out</button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-5 py-7">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Platform administration</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Create pharmacy workspaces and manage who can sign in.</p>
        </div>
        {error && <p role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-950 p-3 text-sm text-rose-800 dark:text-rose-200">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-teal-50 dark:bg-teal-950 p-3 text-sm text-teal-900 dark:text-teal-200">{notice}</p>}
        <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <form method="post" onSubmit={create} className="space-y-4 rounded-xl border border-slate-200 dark:border-navy-700 bg-white dark:bg-navy-800 p-5">
            <h2 className="text-lg font-semibold">Add pharmacy</h2>
            <label className="block text-sm font-semibold">Pharmacy name<input className={input} name="name" required maxLength={120} /></label>
            <label className="block text-sm font-semibold">Workspace code<input className={input} name="code" required minLength={3} maxLength={40} pattern="[a-z0-9][a-z0-9\-]{2,39}" autoCapitalize="none" />
              <span className="text-xs font-normal text-slate-600 dark:text-slate-300">Use lowercase letters, numbers, and hyphens.</span>
            </label>
            <label className="block text-sm font-semibold">Owner name<input className={input} name="ownerName" required maxLength={100} /></label>
            <label className="block text-sm font-semibold">Owner user ID<input className={input} name="username" required minLength={3} maxLength={80} autoCapitalize="none" autoComplete="off" /></label>
            <label className="block text-sm font-semibold">Initial password<input className={input} name="password" type="password" required minLength={14} maxLength={256} autoComplete="new-password" />
              <span className="text-xs font-normal text-slate-600 dark:text-slate-300">Use at least 14 characters. Share it privately with the owner.</span>
            </label>
            <button className={primary} disabled={busy}>Create pharmacy</button>
          </form>
          <section className="space-y-4 rounded-xl border border-slate-200 dark:border-navy-700 bg-white dark:bg-navy-800 p-5">
            <h2 className="text-lg font-semibold">Pharmacies</h2>
            <input className={input} type="search" aria-label="Search pharmacies" placeholder="Search name or workspace code" value={search} onChange={(event) => setSearch(event.target.value)} />
            {!pharmacies && !error && <p className="text-sm text-slate-600 dark:text-slate-300">Loading pharmacies…</p>}
            {visible?.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-300">{search ? 'No matching pharmacies.' : 'No pharmacies added yet.'}</p>}
            <ul className="divide-y divide-slate-200">
              {visible?.map((pharmacy) => <li key={pharmacy.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0 break-words"><p className="font-semibold">{pharmacy.name}</p><p className="text-sm text-slate-600 dark:text-slate-300">{pharmacy.code} · {labels[pharmacy.status]} · {pharmacy.account_count} accounts</p></div>
                <button type="button" className={button} aria-pressed={selectedId === pharmacy.id} aria-label={'Manage ' + pharmacy.name} disabled={busy} onClick={() => select(pharmacy.id)}>Manage</button>
              </li>)}
            </ul>
          </section>
        </div>
        {selected && <section className="space-y-4 rounded-xl border border-slate-200 dark:border-navy-700 bg-white dark:bg-navy-800 p-5" aria-label="Selected pharmacy">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">{selected.name}</h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">{labels[selected.status]}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={'/login?workspace=' + encodeURIComponent(selected.code)} target="_blank" rel="noreferrer" className={button}>Open pharmacy sign-in link</a>
              <button type="button" className={button} onClick={async () => {
                const url = new URL('/login', window.location.origin);
                url.searchParams.set('workspace', selected.code);
                try { await navigator.clipboard.writeText(url.href); setNotice('Pharmacy sign-in link copied.'); }
                catch { setError('Could not copy. Open the pharmacy sign-in link to copy it from the address bar.'); }
              }}>Copy sign-in link</button>
              {selected.status !== 'active' && <button type="button" className={button} disabled={busy} onClick={() => void update('PATCH', { pharmacyId: selected.id, status: 'active' }, 'Pharmacy access restored.')}>Restore access</button>}
              {selected.status === 'active' && <button type="button" className={button} disabled={busy} onClick={() => void update('PATCH', { pharmacyId: selected.id, status: 'blocked' }, 'Pharmacy blocked and sessions ended.')}>Block pharmacy</button>}
              {selected.status !== 'archived' && <button type="button" className={button} disabled={busy} onClick={() => {
                if (window.confirm('Archive this pharmacy and end all its sessions? Store records will be retained.')) {
                  void update('PATCH', { pharmacyId: selected.id, status: 'archived' }, 'Pharmacy archived.');
                }
              }}>Archive pharmacy</button>}
            </div>
          </div>
          <h3 className="font-semibold">Workspace accounts</h3>
          {!accounts && !error && <p className="text-sm text-slate-600 dark:text-slate-300">Loading accounts…</p>}
          {accounts?.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-300">No accounts yet.</p>}
          {accounts && !accounts.some((account) => account.role === 'admin') && <form method="post" className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 dark:border-navy-700 p-3" onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            void update('POST', { ...Object.fromEntries(new FormData(form)), pharmacyId: selected.id }, 'Replacement owner created.').then((saved) => { if (saved) form.reset(); });
          }}>
            <label className="block text-sm font-semibold">Owner name<input className={input} name="name" maxLength={100} required /></label>
            <label className="block text-sm font-semibold">Owner user ID<input className={input} name="username" minLength={3} maxLength={80} required /></label>
            <label className="block text-sm font-semibold">Initial password<input className={input} type="password" name="password" minLength={14} maxLength={256} autoComplete="new-password" required /></label>
            <button className={primary} disabled={busy}>Create replacement owner</button>
          </form>}
          <ul className="divide-y divide-slate-200">
            {accounts?.map((account) => <li key={account.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><p className="font-semibold">{account.name}</p><p className="text-sm text-slate-600 dark:text-slate-300">{account.username} · {account.role === 'admin' ? 'Owner' : 'Staff'} · {account.active ? 'Active' : 'Blocked'}</p></div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={button} disabled={busy} onClick={() => setResetId(account.id)}>Reset password</button>
                  <button type="button" className={button} disabled={busy} onClick={() => void update('PATCH', { pharmacyId: selected.id, account: { id: account.id, active: !account.active } }, account.active ? 'Account blocked and sessions ended.' : 'Account access restored.')}>{account.active ? 'Block account' : 'Unblock account'}</button>
                  <button type="button" className={button} disabled={busy} onClick={() => {
                    const message = account.role === 'admin'
                      ? 'Remove the pharmacy owner and end their sessions? You can create a replacement owner afterward.'
                      : 'Remove this staff account and end its sessions?';
                    if (window.confirm(message)) {
                      void update('PATCH', { pharmacyId: selected.id, account: { id: account.id, remove: true } }, 'Account removed.');
                    }
                  }}>Remove account</button>
                </div>
              </div>
              {resetId === account.id && <form method="post" className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
                event.preventDefault();
                const password = new FormData(event.currentTarget).get('password');
                void update('PATCH', { pharmacyId: selected.id, account: { id: account.id, password } }, 'Password reset and existing sessions ended.').then((saved) => { if (saved) setResetId(''); });
              }}>
                <label className="block text-sm font-semibold">New password<input className={input} type="password" name="password" required minLength={14} maxLength={256} autoComplete="new-password" /></label>
                <button className={primary} disabled={busy}>Save password</button>
                <button type="button" className={button} onClick={() => setResetId('')}>Cancel</button>
              </form>}
            </li>)}
          </ul>
        </section>}
      </main>
    </div>
  );
}
