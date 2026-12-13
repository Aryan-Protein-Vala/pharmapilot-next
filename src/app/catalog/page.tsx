"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight, Database, PackagePlus, Search, SearchX } from "lucide-react";

type Product = {
  id: number;
  name: string;
  composition: string;
  manufacturer: string;
  pack: string;
  barcode: string;
  status?: string;
};

type CatalogData = {
  catalog: { source: string; source_url?: string; built_at: string; product_count: number } | null;
  products: Product[];
  hasMore: boolean;
  capped?: boolean;
};

const pageSize = 25;
const number = new Intl.NumberFormat("en-IN");

export default function CatalogPage() {
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<CatalogData>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const term = query.trim();
  const canSearch = (term.match(/[\p{L}\p{N}\p{M}]/gu)?.length ?? 0) >= 2;

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: term, offset: String(offset) });
        const response = await fetch(`/api/catalog?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error("The reference catalog could not be loaded.");
        const result = await response.json();
        if (controller.signal.aborted) return;
        setData(result);
        setError("");
      } catch (cause) {
        if (!controller.signal.aborted) setError((cause as Error).message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, term ? 160 : 0);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, offset, attempt]);

  function changePage(nextOffset: number) {
    setLoading(true);
    setOffset(nextOffset);
  }

  return (
    <section className="mx-auto max-w-7xl space-y-5">
      <header className="rounded-2xl border border-teal-900 bg-gradient-to-br from-[#113e43] via-[#152b3c] to-navy-900 p-5 text-white shadow-sm sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Medicine catalog</h2>
            <p className="mt-2 text-sm leading-6 text-slate-200">
              Browse Indian medicine products, then review and add the ones your store carries.
            </p>
          </div>
          {data?.catalog && (
            <div className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs text-teal-200">
                <Database size={14} aria-hidden="true" /> Indexed reference records
              </div>
              <strong className="mt-1 block text-2xl leading-none tabular-nums">{number.format(data.catalog.product_count)}</strong>
            </div>
          )}
        </div>
        {data?.catalog && (
          <p className="mt-4 text-xs leading-5 text-slate-300">
            {data.catalog.source_url ? (
              <a href={data.catalog.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-4">
                {data.catalog.source} <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            ) : data.catalog.source}
            {" · "}Check the actual pack for composition, availability, and pricing.
          </p>
        )}
      </header>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-navy-700 dark:bg-navy-800">
        <label htmlFor="catalog-search" className="text-sm font-semibold">Search medicines</label>
        <div className="relative mt-2">
          <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 text-slate-500" />
          <input
            id="catalog-search" type="search" value={query} maxLength={100} autoComplete="off"
            placeholder="Brand, composition, manufacturer or barcode"
            onChange={(event) => {
              if (event.target.value.trim() !== term || offset) setLoading(true);
              setQuery(event.target.value);
              setOffset(0);
            }}
            className="h-11 w-full rounded-lg border border-slate-300 bg-slate-50 pl-10 pr-3 text-sm outline-offset-2 focus:outline-teal-600 dark:border-navy-600 dark:bg-navy-900"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-navy-700 dark:bg-navy-800" aria-busy={loading}>
        {loading ? <p role="status" className="p-5 text-sm text-slate-500 dark:text-slate-300">Loading products…</p>
          : error ? <p role="alert" className="p-5 text-sm">{error} <button className="ml-2 underline" onClick={() => { setLoading(true); retry(attempt + 1); }}>Retry</button></p>
          : !data?.catalog ? <p role="status" className="p-5 text-sm">No catalog has been connected. Ask the store administrator to import a reference dataset.</p>
          : term && !canSearch ? <p role="status" className="p-5 text-sm">Enter at least two letters or digits to search.</p>
          : data.products.length === 0 ? (
            <div className="flex items-start gap-3 p-5">
              <SearchX className="mt-0.5 text-slate-500" size={19} aria-hidden="true" />
              <div>
                <p role="status" className="text-sm font-semibold">No matches for “{term}”</p>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Try a shorter brand name or a composition.</p>
                <button className="mt-2 text-sm font-semibold text-teal-700 underline dark:text-teal-300" onClick={() => { setLoading(true); setQuery(""); setOffset(0); }}>
                  Browse all products
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-navy-700 sm:px-5">
                <h3 className="text-sm font-semibold">{term ? "Search results" : "All products"}</h3>
                <p className="text-xs tabular-nums text-slate-600 dark:text-slate-300" role="status">
                  {number.format(offset + 1)}–{number.format(offset + data.products.length)}{term ? "" : ` of ${number.format(data.catalog.product_count)}`}
                </p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-navy-700" aria-label="Medicine products">
                {data.products.map((product) => (
                  <article key={product.id} className="grid items-center gap-3 px-4 py-3.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_auto] sm:px-5">
                    <div className="min-w-0 break-words">
                      <h4 className="text-sm font-semibold">{product.name}</h4>
                      {product.composition && <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{product.composition}</p>}
                    </div>
                    <div className="min-w-0 break-words text-sm text-slate-600 dark:text-slate-300">
                      {product.manufacturer && <p>{product.manufacturer}</p>}
                      {(product.pack || product.barcode) && <p className="mt-0.5 text-xs">{[product.pack, product.barcode].filter(Boolean).join(" · ")}</p>}
                    </div>
                    {product.status === "discontinued" ? (
                      <span className="text-xs font-medium text-amber-800 dark:text-amber-300">Listed as discontinued</span>
                    ) : (
                      <Link href={`/inventory?reference=${product.id}`} prefetch={false}
                        aria-label={`Set up ${product.name} in inventory`}
                        className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-teal-700 transition hover:border-teal-600 dark:border-navy-600 dark:text-teal-300">
                        <PackagePlus size={15} aria-hidden="true" /> Set up in inventory
                      </Link>
                    )}
                  </article>
                ))}
              </div>
              {(offset > 0 || data.hasMore) && (
                <nav className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 p-4 text-sm dark:border-navy-700" aria-label="Catalog result pages">
                  <button type="button" onClick={() => changePage(offset - pageSize)} disabled={!offset} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 disabled:opacity-40 dark:border-navy-600">
                    <ChevronLeft size={16} aria-hidden="true" /> Previous
                  </button>
                  <span className="tabular-nums">Page {number.format(offset / pageSize + 1)}</span>
                  <button type="button" onClick={() => changePage(offset + pageSize)} disabled={!data.hasMore} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 disabled:opacity-40 dark:border-navy-600">
                    Next <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </nav>
              )}
              {data.capped && <p className="px-5 pb-4 text-sm text-slate-500 dark:text-slate-300">Refine your search to see other matches.</p>}
            </>
          )}
      </div>
    </section>
  );
}
