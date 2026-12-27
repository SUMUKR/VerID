import crypto from "node:crypto";
import { env } from "../config/env.js";

const KEY = Buffer.from(env.encryptionKeyHex, "hex");
if (KEY.length !== 32) {
  throw new Error("ENCRYPTION_KEY_HEX must be 64 hex characters (32 bytes).");
}

/** Encrypts UTF-8 text with AES-256-GCM; returns base64(iv:tag:ciphertext). */
export function encryptText(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

/** Decrypts base64(iv:tag:ciphertext) produced by encryptText. */
export function decryptText(payload: string): string {
  const buf = Buffer.from(payload, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ciphertext = buf.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
    "utf8"
  );
}

/** Encrypts a binary Buffer with AES-256-GCM (iv + tag + ciphertext). */
export function encryptBuffer(plaintext: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}

/** Decrypts a Buffer produced by encryptBuffer. */
export function decryptBuffer(payload: Buffer): Buffer {
  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const ciphertext = payload.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/** Computes SHA-256 hex digest. */
export function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

/** Computes keyed HMAC-SHA256 for privacy-preserving duplicate ID checks. */
export function hmacIdNumber(idNumber: string): string {
  const normalized = idNumber.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return crypto
    .createHmac("sha256", env.idHmacSecret)
    .update(normalized)
    .digest("hex");
}

/** Masks an ID number leaving only the last 4 characters visible. */
export function maskIdNumber(idNumber: string): string {
  const clean = idNumber.trim();
  if (clean.length <= 4) return "****";
  return `${"*".repeat(clean.length - 4)}${clean.slice(-4)}`;
}
