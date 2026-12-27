import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  FileText,
  Trash2,
} from "lucide-react";
import { CameraCapture } from "../components/CameraCapture";
import { ErrorState } from "../components/StateViews";
import {
  compressImage,
  PHOTO_ID_TYPES,
  uploadWithRetry,
  validateDocumentFile,
  validateImageFile,
} from "../lib/imageUtils";

const STEPS = ["Consent & Type", "Documents (1-5)", "Selfie", "Submit"];

interface QueuedDoc {
  file: File;
  previewUrl: string | null;
}

export function UploadWizardPage() {
  const [step, setStep] = useState(0);
  const [docType, setDocType] = useState("SAMPLE_AADHAAR");
  const [consent, setConsent] = useState(false);

  const [docItems, setDocItems] = useState<QueuedDoc[]>([]);
  const [selfieFile, setSelfieFile] = useState<File | null>(null);
  const [selfiePreview, setSelfiePreview] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);

  const navigate = useNavigate();
  const isPhotoId = PHOTO_ID_TYPES.has(docType);

  const handleSelectDocs = (incoming: File[]) => {
    setError(null);
    const combined = [...docItems];
    for (const file of incoming) {
      if (combined.length >= 5) {
        setError("Maximum 5 files allowed per upload.");
        break;
      }
      const err = validateDocumentFile(file);
      if (err) {
        setError(err);
        return;
      }
      const isRasterPreview = /\.(jpe?g|png|webp|bmp)$/i.test(file.name);
      combined.push({
        file,
        previewUrl: isRasterPreview ? URL.createObjectURL(file) : null,
      });
    }
    setDocItems(combined);
  };

  const removeDocAt = (idx: number) => {
    setDocItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSelectSelfie = (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setSelfieFile(file);
    setSelfiePreview(
      /\.(jpe?g|png|webp|bmp)$/i.test(file.name)
        ? URL.createObjectURL(file)
        : null
    );
  };

  const handleSubmit = async () => {
    if (docItems.length === 0 || !consent) return;
    if (isPhotoId && !selfieFile) return;

    setError(null);
    setUploading(true);
    setProgress(5);

    try {
      const compressedDocs = await Promise.all(
        docItems.map((d) => compressImage(d.file))
      );
      const compSelfie = selfieFile ? await compressImage(selfieFile) : null;

      const formData = new FormData();
      formData.append("docType", docType);
      formData.append("consentAccepted", "true");
      for (const f of compressedDocs) {
        formData.append("documents", f);
      }
      if (compSelfie) {
        formData.append("selfie", compSelfie);
      }

      const res = await uploadWithRetry(
        "/api/v1/documents",
        formData,
        setProgress
      );
      if (res.documents.length === 1) {
        navigate(`/documents/${res.documents[0].id}`);
      } else {
        navigate("/dashboard");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Upload failed. Please try again."
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-navy-900 dark:text-white">
          New Document Verification
        </h1>
        <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200">
          Step {step + 1} of {STEPS.length}
        </span>
      </div>

      <ol className="grid grid-cols-4 gap-2">
        {STEPS.map((label, idx) => (
          <li
            key={label}
            className={`p-2.5 rounded-xl border text-xs font-semibold text-center ${
              idx === step
                ? "border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300"
                : idx < step
                  ? "border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300"
                  : "border-slate-200 dark:border-slate-800 text-slate-400"
            }`}
          >
            {label}
          </li>
        ))}
      </ol>

      {error && <ErrorState message={error} />}

      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 space-y-5">
        {step === 0 && (
          <div className="space-y-4">
            <div>
              <label
                htmlFor="docType"
                className="block text-sm font-medium mb-1.5"
              >
                Document Type (All Synthetic Samples)
              </label>
              <select
                id="docType"
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-navy-950 text-sm"
              >
                <optgroup label="Photo IDs (Face Match Required)">
                  <option value="SAMPLE_AADHAAR">
                    Aadhaar-style ID (Sample)
                  </option>
                  <option value="SAMPLE_PAN">PAN-style Card (Sample)</option>
                  <option value="SAMPLE_NATIONAL_ID">
                    Sample National ID Card
                  </option>
                  <option value="SAMPLE_PASSPORT">Sample Passport</option>
                  <option value="SAMPLE_DRIVER_LICENSE">
                    Sample Driver License
                  </option>
                </optgroup>
                <optgroup label="Academic &amp; Other Documents (No Face Match)">
                  <option value="SAMPLE_MARKSHEET">Marksheet (Sample)</option>
                  <option value="SAMPLE_DEGREE_CERT">
                    Degree Certificate (Sample)
                  </option>
                  <option value="SAMPLE_OTHER">Other Document (Sample)</option>
                </optgroup>
              </select>
            </div>

            <label className="flex items-start gap-2.5 p-4 rounded-xl bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 rounded"
              />
              <span>
                I confirm these are synthetic &ldquo;SAMPLE&rdquo; documents and
                consent to VeriID encrypting and processing up to 5 files per
                submission.
              </span>
            </label>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <h2 className="font-bold text-base">
              Upload or Capture Documents (Up to 5 files)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Accepted: JPG, PNG, WEBP, BMP, TIFF, HEIC, PDF (multi-page), DOCX
              — max 10 MB each. Real file content is validated.
            </p>
            <CameraCapture
              label="Files (1–5)"
              multiple
              accept=".jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.heic,.heif,.pdf,.docx"
              facingMode="environment"
              onFilesSelected={handleSelectDocs}
            />

            {docItems.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  {docItems.length} of 5 files selected:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {docItems.map((item, idx) => (
                    <div
                      key={`${item.file.name}-${idx}`}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.previewUrl ? (
                          <img
                            src={item.previewUrl}
                            alt={item.file.name}
                            className="w-12 h-12 rounded-lg object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-lg bg-blue-50 dark:bg-navy-950 flex items-center justify-center shrink-0">
                            <FileText className="w-5 h-5 text-blue-600" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">
                            {item.file.name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {(item.file.size / 1024).toFixed(0)} KB
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeDocAt(idx)}
                        aria-label={`Remove ${item.file.name}`}
                        className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h2 className="font-bold text-base">
              {isPhotoId
                ? "Upload or Capture Selfie (Required for Photo ID)"
                : "Selfie (Optional for Academic / Other Documents)"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isPhotoId
                ? "Face match compares this selfie to the photo on your ID."
                : "Face matching is not applied to marksheets, degree certificates, or other non-photo documents."}
            </p>
            <CameraCapture
              label="Selfie"
              accept=".jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,.heic,.heif"
              facingMode="user"
              onFileSelected={handleSelectSelfie}
            />
            {selfieFile && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {selfieFile.name} ({(selfieFile.size / 1024).toFixed(0)}{" "}
                    KB)
                  </span>
                </p>
                {selfiePreview && (
                  <img
                    src={selfiePreview}
                    alt="Selfie preview"
                    className="max-h-60 rounded-xl border border-slate-200 dark:border-slate-700 object-contain"
                  />
                )}
              </div>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <h2 className="font-bold text-base flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-blue-600" />
              <span>Ready to Encrypt &amp; Submit ({docItems.length} files)</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Each file will be queued and receive its own verification result.
            </p>

            {uploading && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-medium">
                  <span>Encrypting &amp; uploading batch...</span>
                  <span>{progress}%</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-navy-950 overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-200"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            disabled={step === 0 || uploading}
            onClick={() => setStep((s) => s - 1)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold disabled:opacity-40"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          {step < 3 ? (
            <button
              type="button"
              disabled={
                (step === 0 && !consent) ||
                (step === 1 && docItems.length === 0) ||
                (step === 2 && isPhotoId && !selfieFile)
              }
              onClick={() => setStep((s) => s + 1)}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-600 disabled:opacity-40 text-white text-sm font-semibold"
            >
              <span>Next</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={uploading}
              onClick={handleSubmit}
              className="px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-600 disabled:opacity-60 text-white text-sm font-semibold"
            >
              {uploading
                ? "Uploading..."
                : `Submit ${docItems.length} File${docItems.length > 1 ? "s" : ""}`}
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
