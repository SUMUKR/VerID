import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { ShieldCheck, XCircle } from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import { ErrorState, LoadingState } from "../components/StateViews";

interface PublicShareResult {
  valid: boolean;
  reason?: string;
  isSigned?: boolean;
  status?: string;
  expiresAt?: string;
  claims?: Record<string, unknown>;
}

export function PublicSharePage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicShareResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    apiRequest<PublicShareResult>(`/api/v1/public/share/${token}`)
      .then(setData)
      .catch((e) =>
        setError(
          e instanceof ApiError
            ? e.message
            : "Failed to verify shared QR proof"
        )
      )
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) return <LoadingState label="Verifying shared QR proof..." />;
  if (error) {
    return (
      <main className="max-w-lg mx-auto px-4 py-12">
        <ErrorState message={error} />
      </main>
    );
  }
  if (!data) return null;

  return (
    <main className="max-w-lg mx-auto px-4 py-12">
      <div className="p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 shadow-sm space-y-5">
        {data.valid ? (
          <>
            <div className="flex items-center gap-2.5 text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="w-7 h-7" />
              <div>
                <h1 className="text-lg font-bold text-navy-900 dark:text-white">
                  VeriID Shared Proof
                </h1>
                <p className="text-xs text-slate-500">
                  {data.isSigned
                    ? "Cryptographically Signed Document"
                    : "Unsigned Screened Document"}
                </p>
              </div>
            </div>

            <dl className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {Object.entries(data.claims ?? {}).map(([k, v]) => (
                <div key={k} className="py-2.5 flex justify-between">
                  <dt className="text-slate-500 uppercase text-xs font-semibold">
                    {k.replaceAll("_", " ")}
                  </dt>
                  <dd className="font-semibold">
                    {typeof v === "boolean" ? (v ? "Yes" : "No") : String(v)}
                  </dd>
                </div>
              ))}
            </dl>

            <p className="text-xs text-slate-500">
              Valid until:{" "}
              {data.expiresAt ? new Date(data.expiresAt).toLocaleString() : ""}
            </p>
          </>
        ) : (
          <div className="flex items-center gap-3 text-red-600 dark:text-red-400">
            <XCircle className="w-7 h-7 shrink-0" />
            <div>
              <h1 className="text-lg font-bold">Proof Unavailable</h1>
              <p className="text-sm">{data.reason}</p>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
