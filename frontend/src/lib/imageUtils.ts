const MAX_RAW_BYTES = 10 * 1024 * 1024; // 10 MB

const DOC_EXT_RE = /\.(jpe?g|png|webp|bmp|tiff?|heic|heif|pdf|docx)$/i;
const IMG_EXT_RE = /\.(jpe?g|png|webp|bmp|tiff?|heic|heif)$/i;

export const PHOTO_ID_TYPES = new Set([
  "SAMPLE_AADHAAR",
  "SAMPLE_PAN",
  "SAMPLE_NATIONAL_ID",
  "SAMPLE_PASSPORT",
  "SAMPLE_DRIVER_LICENSE",
]);

export function validateDocumentFile(file: File): string | null {
  if (!DOC_EXT_RE.test(file.name)) {
    return `Unsupported file "${file.name}". Accepted: JPG, PNG, WEBP, BMP, TIFF, HEIC, PDF, DOCX.`;
  }
  if (file.size === 0) {
    return `File "${file.name}" is empty.`;
  }
  if (file.size > MAX_RAW_BYTES) {
    return `File "${file.name}" exceeds the 10 MB limit.`;
  }
  return null;
}

export function validateImageFile(file: File): string | null {
  if (!IMG_EXT_RE.test(file.name)) {
    return `Unsupported selfie "${file.name}". Accepted: JPG, PNG, WEBP, BMP, TIFF, HEIC.`;
  }
  if (file.size === 0) {
    return "Selfie file is empty.";
  }
  if (file.size > MAX_RAW_BYTES) {
    return "Selfie is larger than 10 MB.";
  }
  return null;
}

/** Compresses large JPEG/PNG/WEBP images client-side; leaves PDF, DOCX, HEIC, BMP, TIFF intact. */
export async function compressImage(file: File): Promise<File> {
  const browserCompressible =
    file.type === "image/jpeg" ||
    file.type === "image/png" ||
    file.type === "image/webp";
  if (!browserCompressible || file.size <= 450 * 1024) return file;

  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1400;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.86)
    );
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), {
      type: "image/jpeg",
    });
  } catch {
    return file;
  }
}

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

/** Uploads FormData with progress callback and automatic network retries. */
export async function uploadWithRetry(
  path: string,
  formData: FormData,
  onProgress: (pct: number) => void,
  maxAttempts = 3
): Promise<{ document: { id: string }; documents: Array<{ id: string }> }> {
  const token = localStorage.getItem("verid_token");

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await new Promise<{
        document: { id: string };
        documents: Array<{ id: string }>;
      }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", `${API_BASE}${path}`);
        if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            onProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        };

        xhr.onload = () => {
          try {
            const json = JSON.parse(xhr.responseText || "{}");
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(json);
            } else {
              const err = new Error(
                json.error ?? `Upload failed (${xhr.status})`
              );
              (err as Error & { fatal?: boolean }).fatal = xhr.status < 500;
              reject(err);
            }
          } catch {
            reject(new Error("Invalid server response"));
          }
        };

        xhr.onerror = () => reject(new Error("Network error during upload"));
        xhr.ontimeout = () => reject(new Error("Upload timed out"));
        xhr.timeout = 45000;
        xhr.send(formData);
      });
      return result;
    } catch (err) {
      const fatal = (err as Error & { fatal?: boolean }).fatal;
      if (fatal || attempt === maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  throw new Error("Upload failed after retries");
}
