import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { io } from "socket.io-client";
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  RefreshCw,
  Edit3,
  ArrowLeft,
  QrCode,
  ShieldCheck,
  XCircle,
  Trash2,
} from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import { ErrorState, LoadingState } from "../components/StateViews";
import { ConfirmDeleteModal } from "../components/ConfirmDeleteModal";

interface ExtractedField {
  value: string;
  confidence: number;
  userCorrected?: boolean;
}

interface DocumentDetail {
  id: string;
  docType: string;
  status: string;
  isSigned: boolean;
  adminApproved: boolean;
  riskScore: number | null;
  idNumberMasked: string | null;
  decisionReason: string | null;
  extractedFields: Record<string, ExtractedField> | null;
  checks: Array<{
    stage: string;
    status: string;
    confidence: number | null;
    details_json: Record<string, unknown>;
    attempt_count: number;
    duration_ms: number | null;
  }>;
  ledger: Array<{
    seq_num: number;
    event_type: string;
    entry_hash: string;
    created_at: string;
  }>;
  appeals: Array<{
    id: string;
    reason: string;
    status: string;
    admin_notes: string | null;
    created_at: string;
  }>;
  shares: Array<{
    id: string;
    claims_json: Record<string, boolean>;
    expires_at: string;
    revoked_at: string | null;
  }>;
  createdAt: string;
}

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export function DocumentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editingField, setEditingField] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [saving, setSaving] = useState(false);

  // Appeal state
  const [appealReason, setAppealReason] = useState("");
  const [appealMsg, setAppealMsg] = useState<string | null>(null);

  // QR Share state
  const [claimOver18, setClaimOver18] = useState(true);
  const [claimName, setClaimName] = useState(false);
  const [claimDocType, setClaimDocType] = useState(true);
  const [claimStatus, setClaimStatus] = useState(true);
  const [ttlMinutes, setTtlMinutes] = useState(60);
  const [qrResult, setQrResult] = useState<{
    qrDataUrl: string;
    shareUrl: string;
    expiresAt: string;
  } | null>(null);

  const loadDoc = async () => {
    if (!id) return;
    setError(null);
    try {
      const res = await apiRequest<{ document: DocumentDetail }>(
        `/api/v1/documents/${id}`
      );
      setDoc(res.document);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Failed to load document");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDoc();
    const token = localStorage.getItem("verid_token");
    if (!token || !id) return;

    const socket = io(API_BASE, { auth: { token } });
    socket.emit("subscribe:document", id);
    socket.on("verification:update", (evt: { documentId: string }) => {
      if (evt.documentId === id) {
        void loadDoc();
      }
    });
    return () => {
      socket.disconnect();
    };
  }, [id]);

  const submitCorrection = async (fieldName: string) => {
    if (!id || !editValue.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiRequest<{ document: DocumentDetail }>(
        `/api/v1/documents/${id}/fields`,
        {
          method: "PATCH",
          body: JSON.stringify({
            fieldName,
            correctedValue: editValue.trim(),
          }),
        }
      );
      setDoc(res.document);
      setEditingField(null);
      setEditValue("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Failed to update field");
    } finally {
      setSaving(false);
    }
  };

  const handleAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !appealReason.trim()) return;
    setError(null);
    try {
      await apiRequest(`/api/v1/documents/${id}/appeal`, {
        method: "POST",
        body: JSON.stringify({ reason: appealReason.trim() }),
      });
      setAppealReason("");
      setAppealMsg("Appeal submitted for Admin review.");
      await loadDoc();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Appeal failed");
    }
  };

  const handleCreateShare = async () => {
    if (!id) return;
    setError(null);
    try {
      const res = await apiRequest<{
        qrDataUrl: string;
        shareUrl: string;
        expiresAt: string;
      }>(`/api/v1/documents/${id}/share`, {
        method: "POST",
        body: JSON.stringify({
          ttlMinutes,
          claims: {
            over_18: claimOver18,
            full_name: claimName,
            doc_type: claimDocType,
            status: claimStatus,
          },
        }),
      });
      setQrResult(res);
      await loadDoc();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create QR");
    }
  };

  const handleRevokeShare = async (tokenId: string) => {
    setError(null);
    try {
      await apiRequest(`/api/v1/shares/${tokenId}/revoke`, {
        method: "POST",
      });
      await loadDoc();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Revoke failed");
    }
  };

  const handleDeleteDocument = async () => {
    if (!id) return;
    setDeleting(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/documents/${id}`, { method: "DELETE" });
      navigate("/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Delete failed");
      setConfirmDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <LoadingState label="Loading verification result..." />;
  if (error && !doc) return <ErrorState message={error} onRetry={loadDoc} />;
  if (!doc) return null;

  const risk = doc.riskScore ?? 0;
  const riskColor =
    risk >= 70
      ? "bg-red-600"
      : risk >= 30
        ? "bg-amber-500"
        : "bg-emerald-500";

  const canShare =
    doc.status === "VERIFIED" || doc.status === "PASSED_SCREENING";
  const canProceed =
    doc.status === "VERIFIED" ||
    (doc.adminApproved && doc.status !== "REJECTED");

  return (
    <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Dashboard</span>
        </Link>

        <button
          type="button"
          onClick={() => setConfirmDeleteOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold transition"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Delete Document</span>
        </button>
      </div>

      <ConfirmDeleteModal
        open={confirmDeleteOpen}
        deleting={deleting}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={handleDeleteDocument}
      />

      {error && <ErrorState message={error} />}

      {/* Status & Risk Meter */}
      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-navy-900 dark:text-white">
              {doc.docType.replaceAll("_", " ")}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              ID: {doc.idNumberMasked ?? "Pending"} &middot;{" "}
              {new Date(doc.createdAt).toLocaleString()}
            </p>
          </div>
          <span
            className={`px-3 py-1.5 rounded-full text-xs font-bold uppercase ${
              doc.status === "VERIFIED"
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200"
                : doc.status === "PASSED_SCREENING"
                  ? "bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200"
                  : doc.status === "REJECTED"
                    ? "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200"
                    : doc.status === "RETAKE"
                      ? "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200"
                      : "bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-200"
            }`}
          >
            {doc.status.replaceAll("_", " ")}
          </span>
        </div>

        {doc.riskScore !== null && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold">
              <span>Risk Score (probabilistic signals, never 100% proof)</span>
              <span>{risk} / 100</span>
            </div>
            <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-navy-950 overflow-hidden">
              <div
                className={`h-full ${riskColor} transition-all`}
                style={{ width: `${Math.max(4, risk)}%` }}
              />
            </div>
          </div>
        )}

        {doc.decisionReason && (
          <p className="text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-navy-950 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
            {doc.decisionReason}
          </p>
        )}

        {doc.status === "RETAKE" && (
          <Link
            to="/upload"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retake &amp; Re-upload Document</span>
          </Link>
        )}

        {canProceed ? (
          <div className="pt-1">
            <Link
              to={`/documents/${doc.id}/proceed`}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold shadow-sm transition"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Proceed to Next Step</span>
            </Link>
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Proceed to Next Step is locked until this document is Verified or
            approved by an Admin.
          </p>
        )}

        {doc.ledger.length > 0 && (
          <div className="text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span className="truncate">
              Ledger #{doc.ledger[0].seq_num} ({doc.ledger[0].event_type}):{" "}
              <code>{doc.ledger[0].entry_hash.slice(0, 20)}...</code>
            </span>
          </div>
        )}
      </section>

      {/* Appeal Section for Rejected or Not Authenticated Documents */}
      {(doc.status === "REJECTED" || doc.status === "NOT_AUTHENTICATED") && (
        <section className="p-6 rounded-2xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-navy-900 space-y-3">
          <h2 className="font-bold text-base">Submit an Appeal</h2>
          {appealMsg && (
            <p className="text-xs text-emerald-600 dark:text-emerald-400">
              {appealMsg}
            </p>
          )}
          <form onSubmit={handleAppeal} className="space-y-3">
            <textarea
              required
              minLength={5}
              value={appealReason}
              onChange={(e) => setAppealReason(e.target.value)}
              placeholder="Explain why this rejection should be reviewed by an Admin..."
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
              rows={3}
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-600 text-white text-sm font-semibold"
            >
              Submit Appeal
            </button>
          </form>
        </section>
      )}

      {/* Consent-Based QR Sharing */}
      {canShare && (
        <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-4">
          <h2 className="font-bold text-base flex items-center gap-2">
            <QrCode className="w-5 h-5 text-blue-600" />
            <span>Consent-Based QR Proof Sharing</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Choose only the claims to share. Recipients can view the result
            without logging in, and you can revoke access anytime.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={claimOver18}
                onChange={(e) => setClaimOver18(e.target.checked)}
              />
              <span>Over 18 (no DOB)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={claimName}
                onChange={(e) => setClaimName(e.target.checked)}
              />
              <span>Full Name</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={claimDocType}
                onChange={(e) => setClaimDocType(e.target.checked)}
              />
              <span>Document Type</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={claimStatus}
                onChange={(e) => setClaimStatus(e.target.checked)}
              />
              <span>Status</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={ttlMinutes}
              onChange={(e) => setTtlMinutes(Number(e.target.value))}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-navy-950 text-xs"
            >
              <option value={15}>Expires in 15 mins</option>
              <option value={60}>Expires in 1 hour</option>
              <option value={1440}>Expires in 24 hours</option>
            </select>
            <button
              type="button"
              onClick={handleCreateShare}
              className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-600 text-white text-xs font-semibold"
            >
              Generate QR Proof
            </button>
          </div>

          {qrResult && (
            <div className="p-4 rounded-xl bg-blue-50 dark:bg-navy-950 border border-blue-200 dark:border-blue-800 flex flex-col sm:flex-row items-center gap-4">
              <img
                src={qrResult.qrDataUrl}
                alt="Consent Share QR"
                className="w-36 h-36 rounded-lg bg-white p-1.5"
              />
              <div className="space-y-1.5 text-xs break-all">
                <p className="font-semibold">Public Verification Link:</p>
                <a
                  href={qrResult.shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 dark:text-blue-400 underline"
                >
                  {qrResult.shareUrl}
                </a>
                <p className="text-slate-500">
                  Expires: {new Date(qrResult.expiresAt).toLocaleString()}
                </p>
              </div>
            </div>
          )}

          {doc.shares.length > 0 && (
            <div className="space-y-2 pt-2">
              <p className="text-xs font-semibold text-slate-500">
                Active &amp; Past Shares
              </p>
              {doc.shares.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between text-xs p-2.5 rounded-lg border border-slate-200 dark:border-slate-800"
                >
                  <span>
                    Expires {new Date(s.expires_at).toLocaleString()}
                    {s.revoked_at ? " (Revoked)" : ""}
                  </span>
                  {!s.revoked_at && (
                    <button
                      type="button"
                      onClick={() => handleRevokeShare(s.id)}
                      className="text-red-600 hover:underline font-semibold"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Live Timeline */}
      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-4">
        <h2 className="font-bold text-base">Verification Timeline</h2>
        <ol className="space-y-2.5">
          {doc.checks.map((c) => (
            <li
              key={c.stage}
              className="flex items-start justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800"
            >
              <div className="flex items-center gap-3">
                {c.status === "PASSED" ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                ) : c.status === "FAILED" ? (
                  <XCircle className="w-5 h-5 text-red-500 shrink-0" />
                ) : c.status === "WARNING" ? (
                  <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
                ) : (
                  <Clock className="w-5 h-5 text-blue-500 animate-pulse shrink-0" />
                )}
                <div>
                  <p className="text-sm font-semibold">
                    {c.stage.replaceAll("_", " ")}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Status: {c.status}
                  </p>
                </div>
              </div>
              {c.confidence !== null && (
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {c.stage === "QUALITY"
                    ? `Sharpness: ${c.confidence.toFixed(1)}`
                    : `${c.confidence.toFixed(1)}%`}
                </span>
              )}
            </li>
          ))}
        </ol>
      </section>

      {/* Extracted Fields */}
      {doc.extractedFields && (
        <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-4">
          <h2 className="font-bold text-base">
            Extracted Fields &amp; Confidence
          </h2>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {Object.entries(doc.extractedFields).map(([key, field]) => (
              <div
                key={key}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <p className="text-xs uppercase font-semibold text-slate-500 dark:text-slate-400">
                    {key.replaceAll("_", " ")}
                    {field.userCorrected && (
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200 text-[10px]">
                        User Corrected
                      </span>
                    )}
                  </p>
                  {editingField === key ? (
                    <div className="flex gap-2 mt-1">
                      <input
                        type="text"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                      />
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => submitCorrection(key)}
                        className="px-3 py-1 rounded-lg bg-blue-700 text-white text-xs font-semibold"
                      >
                        Recheck
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingField(null)}
                        className="px-2 py-1 text-xs text-slate-500"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <p className="text-sm font-medium mt-0.5">
                      {field.value || "Not detected"}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {field.confidence.toFixed(0)}% conf
                  </span>
                  {editingField !== key && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingField(key);
                        setEditValue(key === "id_number" ? "" : field.value);
                      }}
                      className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Correct</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
