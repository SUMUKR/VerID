import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Scale, ArrowRight, BarChart3, Vault, FileCheck2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiRequest, ApiError } from "../lib/api";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";

interface AdminOverview {
  openAppeals: number;
  totalDocuments: number;
  lockerAccepted: number;
  statusCounts: Record<string, number>;
}

interface QueueData {
  appeals: Array<{
    id: string;
    document_id: string;
    reason: string;
    user_email: string;
    doc_type: string;
    doc_status: string;
    risk_score: number | null;
    created_at: string;
  }>;
  recentAudit: Array<{
    action: string;
    resource_type: string;
    actor_role: string | null;
    created_at: string;
  }>;
}

export function AdminDashboardPage() {
  const { user } = useAuth();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [queue, setQueue] = useState<QueueData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, q] = await Promise.all([
        apiRequest<AdminOverview>("/api/v1/admin/overview"),
        apiRequest<QueueData>("/api/v1/admin/queue"),
      ]);
      setOverview(ov);
      setQueue(q);
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : "Failed to load admin console"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  if (!user) return null;

  return (
    <main className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900">
        <h1 className="text-2xl font-bold text-navy-900 dark:text-white">
          Admin Appeals &amp; Reports Console
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Signed in as <strong>{user.fullName}</strong> ({user.email}) &middot;
          Verification is automatic; Admin handles user appeals and views
          reports.
        </p>
      </section>

      {loading ? (
        <LoadingState label="Loading appeals & reports..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <>
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 flex items-center gap-4">
              <div className="w-11 h-11 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 flex items-center justify-center">
                <Scale className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500 uppercase font-semibold">
                  Open Appeals
                </p>
                <p className="text-2xl font-bold">
                  {overview?.openAppeals ?? 0}
                </p>
              </div>
            </div>

            <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 flex items-center gap-4">
              <div className="w-11 h-11 rounded-xl bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
                <FileCheck2 className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500 uppercase font-semibold">
                  Total Screened
                </p>
                <p className="text-2xl font-bold">
                  {overview?.totalDocuments ?? 0}
                </p>
              </div>
            </div>

            <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 flex items-center gap-4">
              <div className="w-11 h-11 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                <Vault className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500 uppercase font-semibold">
                  Locker Accepted
                </p>
                <p className="text-2xl font-bold">
                  {overview?.lockerAccepted ?? 0}
                </p>
              </div>
            </div>
          </section>

          {/* Status Report Breakdown */}
          <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-3">
            <h2 className="font-bold text-base flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-600" />
              <span>Verification Status Report</span>
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              {["VERIFIED", "REJECTED", "NOT_AUTHENTICATED", "RETAKE"].map(
                (st) => (
                  <div
                    key={st}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800"
                  >
                    <p className="text-slate-500 font-semibold">
                      {st.replaceAll("_", " ")}
                    </p>
                    <p className="text-lg font-bold mt-0.5">
                      {overview?.statusCounts?.[st] ?? 0}
                    </p>
                  </div>
                )
              )}
            </div>
          </section>

          {/* Open Appeals */}
          <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-3">
            <h2 className="font-bold text-base">Open User Appeals</h2>
            {queue && queue.appeals.length > 0 ? (
              <div className="space-y-2.5">
                {queue.appeals.map((a) => (
                  <Link
                    key={a.id}
                    to={`/admin/review/${a.document_id}`}
                    className="flex items-center justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-500 transition"
                  >
                    <div>
                      <p className="font-semibold text-sm">
                        Appeal by {a.user_email} ({a.doc_type.replaceAll("_", " ")})
                      </p>
                      <p className="text-xs text-slate-500">
                        Status: {a.doc_status} &middot; Risk: {a.risk_score ?? 0}/100
                        &middot; {a.reason}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-blue-600 shrink-0" />
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyState
                title="No open appeals"
                description="All verification decisions run automatically. Only user appeals appear here."
              />
            )}
          </section>

          {/* Recent Audit Activity */}
          {queue && queue.recentAudit.length > 0 && (
            <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-3">
              <h2 className="font-bold text-base">Recent Audit Events</h2>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {queue.recentAudit.map((ev, i) => (
                  <div
                    key={i}
                    className="py-2 flex items-center justify-between"
                  >
                    <span className="font-semibold">{ev.action}</span>
                    <span className="text-slate-500">
                      {ev.actor_role ?? "system"} &middot;{" "}
                      {new Date(ev.created_at).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
