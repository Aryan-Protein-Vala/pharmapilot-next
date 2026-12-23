"use client";

import React, { useState, useEffect } from "react";
import {
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Download,
  Trash2,
  RefreshCw,
  Layers,
} from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { parsePackString } from "@/lib/units";
import { parseExpiryInput } from "@/lib/dates";

type ImportType = "Opening Stock" | "Medicine Master" | "Customer Master" | "Supplier Master";
const isPartyMaster = (type: ImportType) => type === "Customer Master" || type === "Supplier Master";
const PARTY_TEMPLATE = "Name,Phone,Address,State Code,GSTIN,Drug License,Email\n";
const STOCK_TEMPLATE = "Item Name,Generic Salt,Company,Packing,HSN,GST %,Schedule,Batch No,Expiry,MRP,PTR,Closing Qty,Rack\n";

interface ParsedPreviewRow {
  rowNum: number;
  status: "OK" | "WARN" | "ERROR";
  reason: string;
  name: string;
  genericName: string;
  manufacturer: string;
  batchNo: string;
  expiryDate: string;
  mrpPaise: number;
  ptrPaise: number;
  qtyBase: number;
  packing: string;
  rack: string;
  schedule: string;
  hsn: string;
  gstRateBp?: number;
  phone?: string;
  address?: string;
  email?: string;
  stateCode?: string;
  gstin?: string;
  drugLicense?: string;
}

interface ImportJob {
  id: string;
  type: string;
  filename: string;
  total_rows: number;
  ok_rows: number;
  failed_rows: number;
  status: string;
  created_at: string;
}

export default function ImportWizardPage() {
  const { success, error, warning, info } = useToast();

  const [importType, setImportType] = useState<ImportType>("Opening Stock");
  const [filename, setFilename] = useState("");
  const [parsedRows, setParsedRows] = useState<ParsedPreviewRow[]>([]);
  const [pastJobs, setPastJobs] = useState<ImportJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [committing, setCommitting] = useState(false);

  const fetchJobs = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/import");
      if (res.ok) {
        const data = await res.json();
        setPastJobs(data || []);
      } else throw new Error();
    } catch {
      error("Could not load import jobs", "Check your connection and retry.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJobs();
  }, []);

  const parseFile = async (name: string, content: string | ArrayBuffer) => {
    setParsedRows([]);
    try {
      let rows: string[][];
      if (typeof content === "string") {
        const { parse } = await import("csv-parse/browser/esm/sync");
        rows = parse(content, { bom: true, skip_empty_lines: true, relax_column_count_less: true });
      } else {
        const { read, utils } = await import("xlsx");
        const workbook = read(content, { dateNF: "yyyy-mm-dd" });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        if (!sheet) throw new Error("The workbook has no sheets.");
        rows = utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: "", blankrows: false });
      }

      if (rows.length < 2) throw new Error("The file contains no data rows.");
      if (rows.length > 10001) throw new Error("Split the migration file into batches of up to 10,000 rows.");
      const [headers, ...values] = rows;
      const header = headers.map((cell) => String(cell).trim().toLowerCase());
      const findCol = (...terms: string[]) => {
        const exact = header.findIndex((cell) => terms.includes(cell));
        return exact >= 0 ? exact : header.findIndex((cell) => terms.some((term) => cell.includes(term)));
      };
      const cols = {
        name: findCol("item name", "name", "medicine", "product", "supplier name", "customer name", "party name"),
        salt: findCol("salt", "generic", "composition"),
        maker: findCol("company", "mfr", "manufacturer"),
        pack: findCol("packing", "pack", "unit"),
        hsn: findCol("hsn"),
        gst: findCol("gst %", "gst rate", "tax rate"),
        schedule: findCol("schedule", "sched"),
        batch: findCol("batch", "lot"),
        expiry: findCol("expiry", "exp"),
        mrp: findCol("mrp", "retail"),
        ptr: findCol("ptr", "cost"),
        qty: findCol("closing qty", "qty", "stock", "balance"),
        rack: findCol("rack", "bin", "shelf"),
        phone: findCol("phone", "mobile"),
        address: findCol("address"),
        stateCode: findCol("state code"),
        gstin: findCol("gstin"),
        drugLicense: findCol("drug license", "drug licence"),
        email: findCol("email", "e-mail"),
      };
      if (cols.name < 0) throw new Error("A name column is required.");
      const openingStock = importType === "Opening Stock";
      const partyMaster = isPartyMaster(importType);
      const preview = values.map((row, index): ParsedPreviewRow => {
        const cell = (column: keyof typeof cols) => String(row[cols[column]] ?? "").trim();
        const packing = cell("pack");
        const qtyText = cell("qty").replaceAll(",", "");
        const qty = Number(qtyText);
        const digits = (value: string) => /^\d+(?:\.\d{1,2})?$/.test(value);
        const mrp = cell("mrp").replaceAll(",", "");
        const ptr = cell("ptr").replaceAll(",", "");
        const gst = cell("gst").replace(/%$/, "").trim();
        const schedule = cell("schedule").toUpperCase();
        const stateCode = cell("stateCode").padStart(cell("stateCode") ? 2 : 0, "0");
        const expiry = openingStock ? parseExpiryInput(cell("expiry")) : undefined;
        const errs: string[] = [];
        if (!cell("name")) errs.push("Name required");
        if (openingStock) {
          if (!cell("batch")) errs.push("Batch required");
          if (!expiry?.valid) errs.push("Valid expiry required");
          if (!digits(mrp) || Number(mrp) <= 0) errs.push("Positive MRP required");
          if (ptr && !digits(ptr)) errs.push("Invalid PTR");
          if (!qtyText || !Number.isSafeInteger(qty) || qty < 0) errs.push("Invalid closing quantity");
        }
        if (!partyMaster && gst && (!digits(gst) || Number(gst) > 100)) errs.push("Invalid GST rate");
        if (!partyMaster && schedule && !["NONE", "OTC", "H", "H1", "X", "NDPS"].includes(schedule)) errs.push("Invalid schedule");
        if (partyMaster && stateCode && !/^\d{2}$/.test(stateCode)) errs.push("Invalid state code");
        return {
          rowNum: index + 2,
          status: errs.length ? "ERROR" : "OK",
          reason: errs.length ? errs.join(", ") : "Ready to commit",
          name: cell("name"),
          genericName: cell("salt"),
          manufacturer: cell("maker"),
          packing,
          batchNo: cell("batch").toUpperCase(),
          expiryDate: expiry?.isoExpiryDate || "",
          mrpPaise: digits(mrp) ? rupeesToPaise(mrp) : 0,
          ptrPaise: digits(ptr) ? rupeesToPaise(ptr) : 0,
          qtyBase: Number.isSafeInteger(qty) && openingStock ? qty * parsePackString(packing).qtyInBaseUnit : 0,
          rack: cell("rack"),
          schedule: schedule && schedule !== "NONE" ? schedule : "none",
          hsn: cell("hsn"),
          gstRateBp: gst && digits(gst) ? Math.round(Number(gst) * 100) : undefined,
          phone: cell("phone"),
          address: cell("address"),
          email: cell("email"),
          stateCode,
          gstin: cell("gstin").toUpperCase(),
          drugLicense: cell("drugLicense"),
        };
      });
      setFilename(name);
      setParsedRows(preview);
    } catch (failure) {
      error("Import preview failed", failure instanceof Error ? failure.message : "Check the file format.");
    }
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setParsedRows([]);
      warning("Large migration file", "Split the file into exports smaller than 8 MB.");
      return;
    }
    await parseFile(file.name, /\.xlsx?$/i.test(file.name) ? await file.arrayBuffer() : await file.text());
  };

  const commitImport = async () => {
    const validRows = parsedRows.filter((r) => r.status === "OK");
    if (validRows.length === 0) {
      error("No Valid Rows", "No rows passed validation.");
      return;
    }

    setCommitting(true);
    try {
      const res = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "commit",
          filename: filename || "marg_import.csv",
          type: importType,
          rows: validRows.map(({ rowNum, status, reason, ...row }) => row),
        }),
      });

      if (!res.ok) {
        const errJson = await res.json();
        throw new Error(errJson.error || "Failed to commit import");
      }

      const result = await res.json();
      success("Import Committed", `Successfully migrated ${result.okCount} rows into ERP ledger!`);
      setParsedRows([]);
      setFilename("");
      fetchJobs();
    } catch (err: any) {
      error("Import Error", err.message || "Failed to commit import.");
    } finally {
      setCommitting(false);
    }
  };

  const undoJob = async (jobId: string) => {
    try {
      const res = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "undo", jobId }),
      });

      if (!res.ok) {
        const errJson = await res.json();
        throw new Error(errJson.error || "Failed to undo import");
      }

      success("Import Reverted", "All records and opening movements reverted atomically.");
      fetchJobs();
    } catch (err: any) {
      error("Undo Error", err.message || "Cannot undo import.");
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([isPartyMaster(importType) ? PARTY_TEMPLATE : STOCK_TEMPLATE], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "marg_erp_migration_template.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto select-none">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-navy-800">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold tracking-tight text-navy-900 dark:text-slate-100">
              Marg migration
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Preview opening stock, medicines, customers or suppliers before importing.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={downloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-navy-700 bg-white dark:bg-navy-800 text-slate-700 hover:bg-slate-50 shadow-sm"
          >
            <Download className="w-3.5 h-3.5 text-slate-500 stroke-[2]" />
            <span>Download Marg Template</span>
          </button>

        </div>
      </div>

      {/* Step 1 & 2: Select Type & Upload */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="p-4 rounded-lg bg-white dark:bg-navy-800 border border-slate-200 dark:border-navy-700 shadow-sm space-y-3">
          <label htmlFor="migration-target" className="block text-xs font-bold text-navy-900 dark:text-slate-100">
            Import records into
          </label>
          <select
            value={importType}
            id="migration-target"
            onChange={(event) => { setImportType(event.target.value as ImportType); setParsedRows([]); }}
            className="w-full h-8 px-2.5 rounded-md border border-slate-200 dark:border-navy-700 bg-slate-50 dark:bg-navy-900 text-xs font-semibold focus:outline-none focus:border-teal-500"
          >
            <option value="Opening Stock">Opening Stock + Medicine Master (Batches & Rates)</option>
            <option value="Medicine Master">Medicine Product Master Only</option>
            <option value="Customer Master">Customer Master (Debtors)</option>
            <option value="Supplier Master">Supplier / Stockist Master (Creditors)</option>
          </select>
          <p className="text-[11px] text-slate-400">
            Supports Marg ERP Excel/CSV exports with automatically normalized pack sizes (e.g. 1x10, 1x15) and MM/YY expiries.
          </p>
        </div>

        <div className="p-4 rounded-lg bg-white dark:bg-navy-800 border border-slate-200 dark:border-navy-700 shadow-sm space-y-3">
          <label htmlFor="migration-file" className="block text-xs font-bold text-navy-900 dark:text-slate-100">
            Upload CSV or Excel
          </label>
          <input
            type="file"
            id="migration-file"
            accept=".csv,.txt,.xls,.xlsx"
            onChange={handleFileUpload}
            className="w-full h-8 text-xs file:mr-3 file:py-1 file:px-3 file:rounded file:border-0 file:text-xs file:font-semibold file:bg-teal-50 file:text-teal-700 hover:file:bg-teal-100"
          />
          <div className="text-[11px] text-slate-400 flex items-center justify-between">
            <span>Use an export from your current system or fill in the blank template.</span>
          </div>
        </div>
      </div>

      {/* Step 5 & 6: Validation Preview Grid */}
      {parsedRows.length > 0 && (
        <div className="rounded-lg bg-white dark:bg-navy-800 border border-slate-200 dark:border-navy-700 shadow-sm overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-navy-700 bg-slate-50/50 dark:bg-navy-900/30 flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold text-navy-900 dark:text-slate-100 block">
                Validation Preview: {filename}
              </span>
              <span className="text-[11px] text-slate-500">
                {parsedRows.filter((r) => r.status === "OK").length} Valid, {parsedRows.filter((r) => r.status === "ERROR").length} Errors
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setParsedRows([])}
                className="px-3 py-1 text-xs font-medium rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                Clear Preview
              </button>
              <button
                onClick={commitImport}
                disabled={committing || parsedRows.filter((r) => r.status === "OK").length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-1 text-xs font-semibold rounded bg-teal-600 hover:bg-teal-700 text-white shadow-sm disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Import valid rows</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-72">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-navy-900/50 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-navy-700 uppercase tracking-wider font-semibold sticky top-0">
                <tr>
                  <th className="py-2.5 px-2 text-center">Row</th>
                  <th className="py-2.5 px-2 text-center">Status</th>
                  <th className="py-2.5 px-3">{isPartyMaster(importType) ? "Party" : "Medicine & Salt"}</th>
                  <th className="py-2.5 px-3">{isPartyMaster(importType) ? "Phone" : "Company"}</th>
                  <th className="py-2.5 px-2 text-center">Batch</th>
                  <th className="py-2.5 px-2 text-center">Expiry</th>
                  <th className="py-2.5 px-3 text-right">MRP</th>
                  <th className="py-2.5 px-3 text-right">Base Qty</th>
                  <th className="py-2.5 px-3">Validation Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-700 font-sans">
                {parsedRows.map((r) => (
                  <tr key={r.rowNum} className="hover:bg-slate-50/70 dark:hover:bg-navy-750 transition-colors">
                    <td className="py-2 px-2 text-center font-mono text-slate-400">{r.rowNum}</td>
                    <td className="py-2 px-2 text-center">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          r.status === "OK"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-semibold text-navy-900 dark:text-slate-100">
                      {r.name}
                      <div className="text-[10px] text-slate-400">{r.genericName}</div>
                    </td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{isPartyMaster(importType) ? r.phone : r.manufacturer}</td>
                    <td className="py-2 px-2 text-center font-mono">{r.batchNo || "—"}</td>
                    <td className="py-2 px-2 text-center font-mono">{r.expiryDate || "—"}</td>
                    <td className="py-2 px-3 text-right font-mono">{importType === "Opening Stock" ? formatINR(r.mrpPaise) : "—"}</td>
                    <td className="py-2 px-3 text-right font-mono font-bold text-teal-700 dark:text-teal-400">
                      {importType === "Opening Stock" ? r.qtyBase : "—"}
                    </td>
                    <td className="py-2 px-3 text-slate-500">{r.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Step 7: Historical Import Jobs & Transactional Undo */}
      <div className="rounded-lg bg-white dark:bg-navy-800 border border-slate-200 dark:border-navy-700 shadow-sm overflow-x-auto">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-navy-700 bg-slate-50/50 dark:bg-navy-900/30 flex items-center justify-between">
          <span className="text-xs font-semibold text-navy-900 dark:text-slate-100">
            Import history
          </span>
        </div>

        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 dark:bg-navy-900/50 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-navy-700 uppercase tracking-wider font-semibold">
            <tr>
              <th className="py-2.5 px-3">Filename</th>
              <th className="py-2.5 px-3">Type</th>
              <th className="py-2.5 px-3">Date</th>
              <th className="py-2.5 px-2 text-center">Total Rows</th>
              <th className="py-2.5 px-2 text-center">Imported</th>
              <th className="py-2.5 px-2 text-center">Status</th>
              <th className="py-2.5 px-3 text-center">Atomic Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-navy-700 font-sans">
            {!pastJobs.length && <tr><td colSpan={7} className="p-5 text-center text-slate-500">
              {loading ? "Loading import history…" : "No previous imports."}
            </td></tr>}
            {pastJobs.map((j) => (
              <tr key={j.id} className="hover:bg-slate-50/70 dark:hover:bg-navy-750 transition-colors">
                <td className="py-2.5 px-3 font-semibold text-navy-900 dark:text-slate-100">{j.filename}</td>
                <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{j.type}</td>
                <td className="py-2.5 px-3 font-mono text-slate-500">{j.created_at.slice(0, 10)}</td>
                <td className="py-2.5 px-2 text-center font-mono">{j.total_rows}</td>
                <td className="py-2.5 px-2 text-center font-mono font-bold text-teal-700 dark:text-teal-400">
                  {j.ok_rows}
                </td>
                <td className="py-2.5 px-2 text-center">
                  <span
                    className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                      j.status === "committed"
                        ? "bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {j.status}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-center">
                  {j.status === "committed" ? (
                    <button
                      onClick={() => undoJob(j.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-rose-200 text-rose-600 hover:bg-rose-50 transition-colors"
                    >
                      <RotateCcw className="w-3 h-3 stroke-[2]" />
                      <span>Undo Import</span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">Reverted</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
