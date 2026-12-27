import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { io } from "socket.io-client";
import {
  FileUp,
  Bell,
  Trash2,
  UploadCloud,
  FileText,
  CheckCircle2,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { apiRequest, ApiError } from "../lib/api";
import {
  compressImage,
  PHOTO_ID_TYPES,
  uploadWithRetry,
  validateDocumentFile,
  validateImageFile,
} from "../lib/imageUtils";
import { CameraCapture } from "../components/CameraCapture";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { ConfirmDeleteModal } from "../components/ConfirmDeleteModal";

interface DocListItem {
  id: string;
  doc_type: string;
  status: string;
  id_number_masked: string | null;
  decision_reason: string | null;
  created_at: string;
}

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export function UserDashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [err, setErr] = useState<string | null>(null);

  // Inline Add Documents (drag & drop + browse + consent + selfie)
  const [docType, setDocType] = useState("SAMPLE_NATIONAL_ID");
  const [consent, setConsent] = useState(false);
  const [docFiles, setDocFiles] = useState<File[]>([]);
  const [selfieFile, setSelfieFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);

  // Document list
  const [docs, setDocs] = useState<DocListItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const isPhotoId = PHOTO_ID_TYPES.has(docType);

  const loadDocs = async (p = page) => {
    setLoadingDocs(true);
    try {
      const data = await apiRequest<{
        items: DocListItem[];
        totalPages: number;
      }>(`/api/v1/documents?page=${p}&limit=8`);
      setDocs(data.items);
      setTotalPages(data.totalPages);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Failed to load documents");
    } finally {
      setLoadingDocs(false);
    }
  };

  useEffect(() => {
    void loadDocs(page);
  }, [page]);

  useEffect(() => {
    const token = localStorage.getItem("verid_token");
    if (!token) return;
    const socket = io(API_BASE, { auth: { token } });
    socket.on(
      "verification:update",
      (evt: { type: string; payload: { status?: string } }) => {
        if (evt.type === "COMPLETED") {
          setLiveNotice(
            `Verification finished: ${evt.payload.status?.replaceAll("_", " ")}`
          );
        }
        void loadDocs(page);
      }
    );
    return () => {
      socket.disconnect();
    };
  }, [page]);

  const addFiles = (incoming: File[]) => {
    setErr(null);
    const next = [...docFiles];
    for (const f of incoming) {
      if (next.length >= 5) {
        setErr("Maximum 5 files allowed at once.");
        break;
      }
      const vErr = validateDocumentFile(f);
      if (vErr) {
        setErr(vErr);
        return;
      }
      next.push(f);
    }
    setDocFiles(next);
  };

  const handleSelectSelfie = (file: File) => {
    const vErr = validateImageFile(file);
    if (vErr) {
      setErr(vErr);
      return;
    }
    setErr(null);
    setSelfieFile(file);
  };

  const handleQuickUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consent || docFiles.length === 0) return;
    if (isPhotoId && !selfieFile) {
      setErr("A selfie is required for photo ID documents.");
      return;
    }
    setErr(null);
    setUploading(true);
    setProgress(5);
    try {
      const compDocs = await Promise.all(docFiles.map(compressImage));
      const compSelfie = selfieFile ? await compressImage(selfieFile) : null;

      const form = new FormData();
      form.append("docType", docType);
      form.append("consentAccepted", "true");
      for (const f of compDocs) form.append("documents", f);
      if (compSelfie) form.append("selfie", compSelfie);

      const res = await uploadWithRetry("/api/v1/documents", form, setProgress);
      setDocFiles([]);
      setSelfieFile(null);
      setProgress(0);
      if (res.documents.length === 1) {
        navigate(`/documents/${res.documents[0].id}`);
      } else {
        await loadDocs(1);
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTargetId) return;
    setDeleting(true);
    setErr(null);
    try {
      await apiRequest(`/api/v1/documents/${deleteTargetId}`, {
        method: "DELETE",
      });
      setDeleteTargetId(null);
      await loadDocs(page);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Failed to delete document");
      setDeleteTargetId(null);
    } finally {
      setDeleting(false);
    }
  };

  if (!user) return null;

  return (
    <main className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy-900 dark:text-white">
            Welcome, {user.fullName}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Personal Verification Account &middot; {user.email}
          </p>
        </div>
        <Link
          to="/upload"
          className="text-xs font-semibold px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-navy-800 transition"
        >
          Step-by-Step Wizard
        </Link>
      </section>

      {liveNotice && (
        <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200 text-sm flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4" />
            <span>{liveNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setLiveNotice(null)}
            className="text-xs underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {err && <ErrorState message={err} />}

      {/* Add Documents Area (Drag & Drop + Browse + Consent + Selfie) */}
      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-4">
        <h2 className="text-lg font-bold text-navy-900 dark:text-white flex items-center gap-2">
          <UploadCloud className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          <span>Add Documents</span>
        </h2>

        <form onSubmit={handleQuickUpload} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="dashDocType"
                className="block text-xs font-medium mb-1"
              >
                Document Type (Synthetic Sample)
              </label>
              <select
                id="dashDocType"
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-navy-950 text-sm"
              >
                <option value="SAMPLE_NATIONAL_ID">Sample National ID</option>
                <option value="SAMPLE_AADHAAR">Aadhaar-style (Sample)</option>
                <option value="SAMPLE_PAN">PAN-style (Sample)</option>
                <option value="SAMPLE_PASSPORT">Sample Passport</option>
                <option value="SAMPLE_DRIVER_LICENSE">
                  Sample Driver License
                </option>
                <option value="SAMPLE_MARKSHEET">Marksheet (Sample)</option>
                <option value="SAMPLE_DEGREE_CERT">
                  Degree Certificate (Sample)
                </option>
                <option value="SAMPLE_OTHER">Other Document (Sample)</option>
              </select>
            </div>

            <div className="flex items-end">
              <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 rounded"
                />
                <span>
                  I confirm these are synthetic &ldquo;SAMPLE&rdquo; files and
                  consent to encrypted verification.
                </span>
              </label>
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              addFiles(Array.from(e.dataTransfer.files));
            }}
            className={`p-6 rounded-2xl border-2 border-dashed text-center transition ${
              dragActive
                ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/30"
                : "border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-navy-950/40"
            }`}
          >
            <UploadCloud className="w-8 h-8 mx-auto text-blue-600 dark:text-blue-400 mb-2" />
            <p className="text-sm font-semibold mb-1">
              Drag &amp; drop up to 5 files here
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              JPG, PNG, WEBP, BMP, TIFF, HEIC, PDF (multi-page), DOCX &middot;
              max 10 MB each
            </p>
            <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-600 text-white text-xs font-semibold cursor-pointer">
              <span>Browse Files</span>
              <input
                type="file"
                multiple
                accept=".jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.heic,.heif,.pdf,.docx"
                className="hidden"
                onChange={(e) => {
                  addFiles(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          {docFiles.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {docFiles.map((f, i) => (
                <div
                  key={`${f.name}-${i}`}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
                >
                  <FileText className="w-3.5 h-3.5 text-blue-600" />
                  <span className="max-w-[160px] truncate">{f.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setDocFiles((prev) => prev.filter((_, idx) => idx !== i))
                    }
                    className="text-red-500 font-bold"
                  >
                    &times;
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Selfie step */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
            <p className="text-xs font-semibold">
              Selfie {isPhotoId ? "(Required for Photo IDs)" : "(Optional)"}
            </p>
            <CameraCapture
              label="Selfie"
              accept=".jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.heic,.heif"
              facingMode="user"
              onFileSelected={handleSelectSelfie}
            />
            {selfieFile && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{selfieFile.name}</span>
              </p>
            )}
          </div>

          {uploading && (
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-navy-950 overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}

          <button
            type="submit"
            disabled={
              uploading ||
              !consent ||
              docFiles.length === 0 ||
              (isPhotoId && !selfieFile)
            }
            className="px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-600 disabled:opacity-50 text-white text-sm font-semibold"
          >
            {uploading
              ? `Uploading (${progress}%)...`
              : `Verify ${docFiles.length || ""} Document${docFiles.length > 1 ? "s" : ""}`}
          </button>
        </form>
      </section>

      {/* Document List Below */}
      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-4">
        <h2 className="text-lg font-bold text-navy-900 dark:text-white flex items-center gap-2">
          <FileUp className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          <span>Your Documents</span>
        </h2>

        {loadingDocs ? (
          <LoadingState label="Loading your documents..." />
        ) : docs.length === 0 ? (
          <EmptyState
            title="No documents yet"
            description="Use the Add Documents area above to upload synthetic sample files and track automatic verification."
          />
        ) : (
          <div className="space-y-3">
            {docs.map((d) => (
              <div
                key={d.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-blue-500 transition flex items-center justify-between gap-3"
              >
                <Link to={`/documents/${d.id}`} className="flex-1 min-w-0">
                  <p className="font-semibold text-sm truncate">
                    {d.doc_type.replaceAll("_", " ")}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    ID: {d.id_number_masked ?? "Pending"} &middot;{" "}
                    {new Date(d.created_at).toLocaleString()}
                  </p>
                </Link>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                      d.status === "VERIFIED"
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200"
                        : d.status === "REJECTED"
                          ? "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200"
                          : d.status === "RETAKE"
                            ? "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200"
                            : "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                    }`}
                  >
                    {d.status.replaceAll("_", " ")}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDeleteTargetId(d.id)}
                    aria-label={`Delete ${d.doc_type}`}
                    className="p-2 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}

            <ConfirmDeleteModal
              open={deleteTargetId !== null}
              deleting={deleting}
              onCancel={() => setDeleteTargetId(null)}
              onConfirm={confirmDelete}
            />

            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg border disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="text-xs text-slate-500">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg border disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
