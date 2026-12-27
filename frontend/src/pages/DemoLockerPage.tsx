import React, { useEffect, useState } from "react";
import { Vault, ShieldCheck, XCircle, AlertTriangle, Upload } from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import { PHOTO_ID_TYPES } from "../lib/imageUtils";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";

interface LockerScreenResponse {
  documentId: string;
  status: string;
  acceptedIntoLocker: boolean;
  riskScore: number | null;
  reasons: string[];
  isSigned: boolean;
  adminApproved: boolean;
  idNumberMasked: string | null;
  message: string;
}

interface LockerItem {
  id: string;
  document_id: string;
  doc_type: string;
  holder_name: string | null;
  id_number_masked: string | null;
  verification_status: string;
  risk_score: number | null;
  accepted_at: string;
}

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export function DemoLockerPage() {
  const [docType, setDocType] = useState("SAMPLE_NATIONAL_ID");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [selfieFile, setSelfieFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<LockerScreenResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [items, setItems] = useState<LockerItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(true);

  const isPhotoId = PHOTO_ID_TYPES.has(docType);

  const loadItems = async () => {
    setLoadingItems(true);
    try {
      const res = await apiRequest<{ items: LockerItem[] }>(
        "/api/v1/locker/demo/items"
      );
      setItems(res.items);
    } catch {
      // Ignore if empty
    } finally {
      setLoadingItems(false);
    }
  };

  useEffect(() => {
    void loadItems();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) return;
    setError(null);
    setResult(null);
    setSubmitting(true);

    try {
      const form = new FormData();
      form.append("docType", docType);
      form.append("document", docFile);
      if (selfieFile) form.append("selfie", selfieFile);

      const token = localStorage.getItem("verid_token");
      const resp = await fetch(`${API_BASE}/api/v1/locker/demo/screen`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: form,
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new ApiError(data.error ?? "Screening failed", resp.status);
      }
      setResult(data as LockerScreenResponse);
      await loadItems();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Locker screening failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-2">
        <div className="flex items-center gap-2.5">
          <Vault className="w-6 h-6 text-blue-600 dark:text-blue-400" />
          <h1 className="text-2xl font-bold text-navy-900 dark:text-white">
            CivicVault — Mock Document Locker
          </h1>
          <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200">
            Simulated Demo
          </span>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Demonstrates VeriID acting as a fraud-screening gateway for a mock
          digital document locker. Only <strong>Verified</strong> or{" "}
          <strong>Admin-Approved</strong> documents are accepted into the
          locker.
        </p>
      </section>

      {error && <ErrorState message={error} />}

      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-4">
        <h2 className="font-bold text-base flex items-center gap-2">
          <Upload className="w-4 h-4 text-blue-600" />
          <span>Submit Document to Mock Locker</span>
        </h2>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="lockerDocType"
                className="block text-xs font-medium mb-1"
              >
                Document Type
              </label>
              <select
                id="lockerDocType"
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-navy-950 text-sm"
              >
                <option value="SAMPLE_NATIONAL_ID">Sample National ID</option>
                <option value="SAMPLE_AADHAAR">Aadhaar-style (Sample)</option>
                <option value="SAMPLE_PAN">PAN-style (Sample)</option>
                <option value="SAMPLE_MARKSHEET">Marksheet (Sample)</option>
                <option value="SAMPLE_DEGREE_CERT">
                  Degree Certificate (Sample)
                </option>
              </select>
            </div>

            <div>
              <label
                htmlFor="lockerDocFile"
                className="block text-xs font-medium mb-1"
              >
                Document File
              </label>
              <input
                id="lockerDocFile"
                type="file"
                required
                onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-blue-700 file:text-white file:font-semibold"
              />
            </div>

            <div>
              <label
                htmlFor="lockerSelfieFile"
                className="block text-xs font-medium mb-1"
              >
                Selfie {isPhotoId ? "(Required)" : "(Optional)"}
              </label>
              <input
                id="lockerSelfieFile"
                type="file"
                required={isPhotoId}
                onChange={(e) => setSelfieFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-700 file:text-white file:font-semibold"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !docFile}
            className="px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-600 disabled:opacity-60 text-white text-sm font-semibold"
          >
            {submitting
              ? "Screening via VeriID..."
              : "Screen & Submit to Locker"}
          </button>
        </form>
      </section>

      {result && (
        <section
          className={`p-6 rounded-2xl border space-y-3 ${
            result.acceptedIntoLocker
              ? "border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30"
              : result.status === "NEEDS_REVIEW"
                ? "border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30"
                : "border-red-300 bg-red-50/70 dark:border-red-800 dark:bg-red-950/30"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {result.acceptedIntoLocker ? (
                <ShieldCheck className="w-6 h-6 text-emerald-600" />
              ) : result.status === "NEEDS_REVIEW" ? (
                <AlertTriangle className="w-6 h-6 text-amber-600" />
              ) : (
                <XCircle className="w-6 h-6 text-red-600" />
              )}
              <h3 className="font-bold text-base">
                {result.acceptedIntoLocker
                  ? "Accepted into Mock Locker"
                  : "Blocked from Locker"}
              </h3>
            </div>
            <span className="text-xs font-bold px-3 py-1 rounded-full bg-white/80 dark:bg-navy-950">
              Status: {result.status} &middot; Risk: {result.riskScore ?? 0}/100
            </span>
          </div>
          <p className="text-sm">{result.message}</p>
          {result.reasons.length > 0 && (
            <ul className="list-disc pl-5 text-xs space-y-1">
              {result.reasons.map((r, idx) => (
                <li key={idx}>{r}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-4">
        <h2 className="font-bold text-base">
          Accepted Documents in Locker ({items.length})
        </h2>
        {loadingItems ? (
          <LoadingState label="Loading locker items..." />
        ) : items.length === 0 ? (
          <EmptyState
            title="Locker is empty"
            description="Submit a genuine signed sample document (or get an uncertain one approved by Admin) to store it in the mock locker."
          />
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {items.map((it) => (
              <div
                key={it.id}
                className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <div>
                  <p className="font-semibold">
                    {it.doc_type.replaceAll("_", " ")} &middot;{" "}
                    {it.holder_name ?? "Verified Holder"}
                  </p>
                  <p className="text-xs text-slate-500">
                    ID: {it.id_number_masked ?? "N/A"} &middot; Accepted{" "}
                    {new Date(it.accepted_at).toLocaleString()}
                  </p>
                </div>
                <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">
                  {it.verification_status}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
