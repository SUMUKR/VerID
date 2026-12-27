export const PHOTO_ID_TYPES = new Set([
  "SAMPLE_AADHAAR",
  "SAMPLE_PAN",
  "SAMPLE_NATIONAL_ID",
  "SAMPLE_PASSPORT",
  "SAMPLE_DRIVER_LICENSE",
]);

export const ALLOWED_DOC_TYPES = new Set([
  ...PHOTO_ID_TYPES,
  "SAMPLE_MARKSHEET",
  "SAMPLE_DEGREE_CERT",
  "SAMPLE_OTHER",
]);

const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "mif1", "msf1"]);

/**
 * Validates real file content via magic bytes and container headers (never trusts extension).
 */
export function detectRealFileMime(buf: Buffer): string | null {
  if (buf.length < 12) return null;

  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (buf[0] === 0x42 && buf[1] === 0x4d) {
    return "image/bmp";
  }
  if (
    (buf[0] === 0x49 &&
      buf[1] === 0x49 &&
      buf[2] === 0x2a &&
      buf[3] === 0x00) ||
    (buf[0] === 0x4d &&
      buf[1] === 0x4d &&
      buf[2] === 0x00 &&
      buf[3] === 0x2a)
  ) {
    return "image/tiff";
  }
  if (buf.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = buf.subarray(8, 12).toString("ascii").toLowerCase();
    if (HEIC_BRANDS.has(brand)) return "image/heic";
  }
  if (buf.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "application/pdf";
  }
  if (
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    buf[2] === 0x03 &&
    buf[3] === 0x04
  ) {
    // Verify DOCX ZIP contains [Content_Types].xml and word/document.xml
    const raw = buf.toString("latin1");
    if (
      raw.includes("[Content_Types].xml") &&
      raw.includes("word/document.xml")
    ) {
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    }
  }

  return null;
}

export function isImageMime(mime: string | null): boolean {
  return (
    mime === "image/jpeg" ||
    mime === "image/png" ||
    mime === "image/webp" ||
    mime === "image/bmp" ||
    mime === "image/tiff" ||
    mime === "image/heic"
  );
}
