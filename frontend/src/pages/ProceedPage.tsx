import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, FileCheck2 } from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import { ErrorState, LoadingState } from "../components/StateViews";
import { useAuth } from "../context/AuthContext";

interface EligibilityData {
  eligible: boolean;
  documentId: string;
  docType: string;
  status: string;
  isSigned: boolean;
  adminApproved: boolean;
  idNumberMasked: string | null;
  applicantName: string;
}

interface Receipt {
  submitted: boolean;
  applicationRef: string;
  submittedAt: string;
}

export function ProceedPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [elig, setElig] = useState<EligibilityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [purpose, setPurpose] = useState("Account Opening (Sample)");
  const [contactEmail, setContactEmail] = useState(user?.email ?? "");
  const [declarationAccepted, setDeclarationAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  useEffect(() => {
    if (!id) return;
    apiRequest<EligibilityData>(`/api/v1/documents/${id}/next-step`)
      .then((d) => {
        setElig(d);
        if (!contactEmail && user?.email) setContactEmail(user.email);
      })
      .catch((e) =>
        setError(
          e instanceof ApiError
            ? e.message
            : "Document is not eligible for the next step"
        )
      )
      .finally(() => setLoading(false));
  }, [id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<Receipt>(
        `/api/v1/documents/${id}/next-step`,
        {
          method: "POST",
          body: JSON.stringify({
            purpose,
            contactEmail,
            declarationAccepted,
          }),
        }
      );
      setReceipt(res);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingState label="Checking document eligibility..." />;

  return (
    <main className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      <Link
        to={id ? `/documents/${id}` : "/dashboard"}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Document Result</span>
      </Link>

      {error && <ErrorState message={error} />}

      {elig && !receipt && (
        <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-5">
          <div className="flex items-center gap-2.5 text-emerald-600 dark:text-emerald-400">
            <FileCheck2 className="w-6 h-6" />
            <div>
              <h1 className="text-xl font-bold text-navy-900 dark:text-white">
                Sample Application Form (Next Step)
              </h1>
              <p className="text-xs text-slate-500">
                Unlocked for {elig.status.replaceAll("_", " ")} document (
                {elig.docType.replaceAll("_", " ")})
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs p-3.5 rounded-xl bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-slate-800">
              <div>
                <span className="text-slate-500">Applicant Name</span>
                <p className="font-semibold">
                  {elig.applicantName || user?.fullName}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Masked Document ID</span>
                <p className="font-semibold">{elig.idNumberMasked ?? "N/A"}</p>
              </div>
            </div>

            <div>
              <label
                htmlFor="purpose"
                className="block text-sm font-medium mb-1"
              >
                Application Purpose
              </label>
              <select
                id="purpose"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-navy-950 text-sm"
              >
                <option value="Account Opening (Sample)">
                  Account Opening (Sample)
                </option>
                <option value="University Enrollment (Sample)">
                  University Enrollment (Sample)
                </option>
                <option value="Employment Onboarding (Sample)">
                  Employment Onboarding (Sample)
                </option>
              </select>
            </div>

            <div>
              <label
                htmlFor="contactEmail"
                className="block text-sm font-medium mb-1"
              >
                Contact Email
              </label>
              <input
                id="contactEmail"
                type="email"
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                required
                checked={declarationAccepted}
                onChange={(e) => setDeclarationAccepted(e.target.checked)}
                className="mt-0.5 rounded"
              />
              <span>
                I declare that the verified sample identity information
                submitted in this application is accurate.
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-semibold"
            >
              {submitting ? "Submitting..." : "Submit Sample Application"}
            </button>
          </form>
        </section>
      )}

      {receipt && (
        <section className="p-6 rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 space-y-3">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-6 h-6" />
            <h2 className="text-lg font-bold">Application Submitted</h2>
          </div>
          <p className="text-sm">
            Reference: <strong>{receipt.applicationRef}</strong>
          </p>
          <p className="text-xs text-slate-500">
            Submitted at {new Date(receipt.submittedAt).toLocaleString()}
          </p>
        </section>
      )}
    </main>
  );
}
