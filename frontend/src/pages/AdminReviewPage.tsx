import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, AlertTriangle } from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import { ErrorState, LoadingState } from "../components/StateViews";

interface AdminDocPayload {
  document: {
    id: string;
    doc_type: string;
    status: string;
    is_signed: boolean;
    risk_score: number | null;
    id_number_masked: string | null;
    decision_reason: string | null;
    user_email: string;
  };
  checks: Array<{
    stage: string;
    status: string;
    details_json: Record<string, unknown>;
  }>;
  appeals: Array<{
    id: string;
    reason: string;
    status: string;
  }>;
}

export function AdminReviewPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<AdminDocPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!id) return;
    apiRequest<AdminDocPayload>(`/api/v1/admin/documents/${id}`)
      .then(setData)
      .catch((e) =>
        setError(e instanceof ApiError ? e.message : "Failed to load case")
      )
      .finally(() => setLoading(false));
  }, [id]);

  const submitDecision = async (decision: "APPROVE" | "REJECT" | "REVOKE") => {
    if (!id || notes.trim().length < 3) {
      setError("Please enter brief review notes (at least 3 characters).");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/admin/documents/${id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision, notes: notes.trim() }),
      });
      navigate("/admin");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Decision failed");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingState label="Loading case details..." />;
  if (error && !data) return <ErrorState message={error} />;
  if (!data) return null;

  const tamperCheck = data.checks.find((c) => c.stage === "TAMPER");
  const boxes =
    (tamperCheck?.details_json?.boxes as Array<{
      x: number;
      y: number;
      w: number;
      h: number;
      label: string;
    }>) ?? [];

  return (
    <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <Link
        to="/admin"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Admin Console</span>
      </Link>

      {error && <ErrorState message={error} />}

      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-3">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold">
            Case Review: {data.document.doc_type.replaceAll("_", " ")}
          </h1>
          <span className="text-xs font-bold px-3 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
            Risk {data.document.risk_score ?? 0} / 100
          </span>
        </div>
        <p className="text-xs text-slate-500">
          User: {data.document.user_email} &middot; Signed:{" "}
          {data.document.is_signed ? "Yes (Ed25519)" : "No"} &middot; Masked ID:{" "}
          {data.document.id_number_masked ?? "N/A"}
        </p>
        <p className="text-sm p-3 rounded-xl bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-slate-800">
          {data.document.decision_reason}
        </p>
      </section>

      {boxes.length > 0 && (
        <section className="p-6 rounded-2xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-navy-900 space-y-3">
          <h2 className="font-bold text-base flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-500" />
            <span>Highlighted Suspicious Regions (Warning Signs)</span>
          </h2>
          <div className="relative w-full h-56 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-navy-950 overflow-hidden">
            {boxes.map((b, i) => (
              <div
                key={i}
                title={b.label}
                style={{
                  left: `${b.x * 100}%`,
                  top: `${b.y * 100}%`,
                  width: `${b.w * 100}%`,
                  height: `${b.h * 100}%`,
                }}
                className="absolute border-2 border-red-500 bg-red-500/15 text-[10px] text-red-700 dark:text-red-300 p-1"
              >
                {b.label}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-4">
        <h2 className="font-bold text-base">Admin Decision</h2>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Enter review notes..."
          rows={3}
          className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
        />
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitDecision("APPROVE")}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold"
          >
            {data.document.is_signed ? "Approve (Verified)" : "Approve (Screening)"}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitDecision("REJECT")}
            className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold"
          >
            Reject
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitDecision("REVOKE")}
            className="px-4 py-2 rounded-xl border border-red-500 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 text-sm font-semibold"
          >
            Revoke &amp; Log to Ledger
          </button>
        </div>
      </section>
    </main>
  );
}
