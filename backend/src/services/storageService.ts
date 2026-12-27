import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { env } from "../config/env.js";
import { decryptBuffer, encryptBuffer } from "../utils/crypto.js";

/** Saves a buffer encrypted with AES-256-GCM and returns the stored file path. */
export async function saveEncryptedFile(
  buffer: Buffer,
  prefix: string
): Promise<string> {
  await fs.mkdir(env.uploadDir, { recursive: true });
  const filename = `${prefix}_${crypto.randomUUID()}.enc`;
  const fullPath = path.join(env.uploadDir, filename);
  const encrypted = encryptBuffer(buffer);
  await fs.writeFile(fullPath, encrypted);
  return fullPath;
}

/** Reads and decrypts a stored file into memory. */
export async function readEncryptedFile(filePath: string): Promise<Buffer> {
  const encrypted = await fs.readFile(filePath);
  return decryptBuffer(encrypted);
}

/** Deletes an encrypted file if it exists. */
export async function deleteEncryptedFile(filePath: string): Promise<void> {
  await fs.unlink(filePath).catch(() => undefined);
}
