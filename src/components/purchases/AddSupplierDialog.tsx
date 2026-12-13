"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

export type Supplier = {
  id: string;
  name: string;
  gstin: string;
  state_code: string;
  phone: string;
};

export function AddSupplierDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (data: Supplier) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/purchases/suppliers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget))),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Supplier could not be saved.");
      onCreated(result);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setPending(false);
    }
  }

  const inputClass = "mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-normal dark:border-navy-600 dark:bg-navy-900";

  return (
    <dialog ref={dialog} aria-labelledby="supplier-title"
      onCancel={(event) => { event.preventDefault(); if (!pending) onClose(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/60 dark:border-navy-700 dark:bg-navy-800 dark:text-slate-100">
      <h2 id="supplier-title" className="text-lg font-semibold">Add supplier</h2>
      <form onSubmit={submit} className="mt-4 grid gap-3 text-sm">
        <label className="font-semibold">Supplier name
          <input name="name" required autoFocus maxLength={150} className={inputClass} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="font-semibold">GSTIN
            <input name="gstin" placeholder="Optional" maxLength={15} className={inputClass} />
          </label>
          <label className="font-semibold">State code
            <input name="stateCode" inputMode="numeric" pattern="[0-9]{2}" maxLength={2} placeholder="From GSTIN or enter manually" className={inputClass} />
          </label>
        </div>
        <label className="font-semibold">Phone
          <input name="phone" type="tel" maxLength={30} className={inputClass} />
        </label>
        <label className="font-semibold">Address
          <input name="address" maxLength={300} className={inputClass} />
        </label>
        <label className="font-semibold">Drug licence number
          <input name="drugLicense" maxLength={80} className={inputClass} />
        </label>
        {error && <p role="alert" className="font-medium text-rose-700 dark:text-rose-300">{error}</p>}
        <div className="mt-1 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={pending} className="rounded-lg border border-slate-300 px-3 py-2 dark:border-navy-600">Cancel</button>
          <button type="submit" disabled={pending} className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
            {pending ? "Saving…" : "Save supplier"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
