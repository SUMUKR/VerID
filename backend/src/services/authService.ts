import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import { pool } from "../db/pool.js";
import { env } from "../config/env.js";
import { decryptText, encryptText } from "../utils/crypto.js";
import { recordAudit } from "./auditService.js";

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  role: "user" | "admin";
  totpEnabled: boolean;
  consentGivenAt: string | null;
}

function signToken(user: {
  id: string;
  email: string;
  role: "user" | "admin";
  tokenVersion?: number;
}) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      tv: user.tokenVersion ?? 1,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn as jwt.SignOptions["expiresIn"] }
  );
}

export async function registerUser(params: {
  email: string;
  fullName: string;
  password: string;
  consentAccepted: boolean;
  ipAddress?: string;
}): Promise<{ user: PublicUser; token: string }> {
  if (!params.consentAccepted) {
    throw Object.assign(new Error("Explicit privacy consent is required"), {
      statusCode: 400,
    });
  }

  const normalizedEmail = params.email.trim().toLowerCase();
  const existing = await pool.query(
    "SELECT id FROM users WHERE email = $1",
    [normalizedEmail]
  );
  if (existing.rowCount && existing.rowCount > 0) {
    throw Object.assign(new Error("Email is already registered"), {
      statusCode: 409,
    });
  }

  const passwordHash = await argon2.hash(params.password, {
    type: argon2.argon2id,
  });
  // Public sign-up always creates a standard 'user' account; any client role is ignored.
  const role = "user" as const;

  const result = await pool.query(
    `INSERT INTO users (email, full_name, password_hash, role, consent_given_at)
     VALUES ($1, $2, $3, $4, NOW())
     RETURNING id, email, full_name, role, totp_enabled, consent_given_at`,
    [normalizedEmail, params.fullName.trim(), passwordHash, role]
  );

  const row = result.rows[0];
  const user: PublicUser = {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    totpEnabled: row.totp_enabled,
    consentGivenAt: row.consent_given_at,
  };

  await recordAudit({
    actorId: user.id,
    actorRole: user.role,
    action: "USER_REGISTERED",
    resourceType: "user",
    resourceId: user.id,
    ipAddress: params.ipAddress,
  });

  return {
    user,
    token: signToken({ ...user, tokenVersion: row.token_version ?? 1 }),
  };
}

export async function loginUser(params: {
  email: string;
  password: string;
  totpCode?: string;
  ipAddress?: string;
}): Promise<{
  user?: PublicUser;
  token?: string;
  requires2FA?: boolean;
}> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const result = await pool.query(
    `SELECT id, email, full_name, password_hash, role, totp_secret_enc, totp_enabled, consent_given_at, token_version
     FROM users
     WHERE email = $1 AND deleted_at IS NULL`,
    [normalizedEmail]
  );

  if (!result.rowCount || result.rowCount === 0) {
    throw Object.assign(new Error("Invalid email or password"), {
      statusCode: 401,
    });
  }

  const row = result.rows[0];
  const valid = await argon2.verify(row.password_hash, params.password);
  if (!valid) {
    throw Object.assign(new Error("Invalid email or password"), {
      statusCode: 401,
    });
  }

  if (row.totp_enabled) {
    if (!params.totpCode) {
      return { requires2FA: true };
    }
    const secret = decryptText(row.totp_secret_enc);
    const isTotpValid = authenticator.verify({
      token: params.totpCode.trim(),
      secret,
    });
    if (!isTotpValid) {
      throw Object.assign(new Error("Invalid 2FA verification code"), {
        statusCode: 401,
      });
    }
  }

  const user: PublicUser = {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    totpEnabled: row.totp_enabled,
    consentGivenAt: row.consent_given_at,
  };

  await recordAudit({
    actorId: user.id,
    actorRole: user.role,
    action: "USER_LOGIN",
    resourceType: "user",
    resourceId: user.id,
    ipAddress: params.ipAddress,
  });

  return {
    user,
    token: signToken({ ...user, tokenVersion: row.token_version ?? 1 }),
  };
}

export async function getUserProfile(userId: string): Promise<PublicUser> {
  const result = await pool.query(
    `SELECT id, email, full_name, role, totp_enabled, consent_given_at
     FROM users WHERE id = $1 AND deleted_at IS NULL`,
    [userId]
  );
  if (!result.rowCount) {
    throw Object.assign(new Error("User not found"), { statusCode: 404 });
  }
  const row = result.rows[0];
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    totpEnabled: row.totp_enabled,
    consentGivenAt: row.consent_given_at,
  };
}

export async function setup2FA(userId: string, email: string) {
  const secret = authenticator.generateSecret();
  const otpauthUrl = authenticator.keyuri(email, "VeriID", secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl);

  await pool.query(
    `UPDATE users SET totp_secret_enc = $1, updated_at = NOW() WHERE id = $2`,
    [encryptText(secret), userId]
  );

  return { qrDataUrl, manualKey: secret };
}

export async function enable2FA(
  userId: string,
  code: string,
  ipAddress?: string
) {
  const result = await pool.query(
    `SELECT totp_secret_enc, role FROM users WHERE id = $1`,
    [userId]
  );
  const row = result.rows[0];
  if (!row?.totp_secret_enc) {
    throw Object.assign(new Error("2FA setup has not been initiated"), {
      statusCode: 400,
    });
  }

  const secret = decryptText(row.totp_secret_enc);
  const valid = authenticator.verify({ token: code.trim(), secret });
  if (!valid) {
    throw Object.assign(new Error("Invalid 2FA code"), { statusCode: 400 });
  }

  await pool.query(
    `UPDATE users SET totp_enabled = TRUE, updated_at = NOW() WHERE id = $1`,
    [userId]
  );

  await recordAudit({
    actorId: userId,
    actorRole: row.role,
    action: "USER_2FA_ENABLED",
    resourceType: "user",
    resourceId: userId,
    ipAddress,
  });

  return { totpEnabled: true };
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 8) return "New password must be at least 8 characters";
  if (!/[A-Z]/.test(password))
    return "New password must contain at least one uppercase letter";
  if (!/[a-z]/.test(password))
    return "New password must contain at least one lowercase letter";
  if (!/[0-9]/.test(password))
    return "New password must contain at least one digit";
  if (!/[^A-Za-z0-9]/.test(password))
    return "New password must contain at least one special character";
  return null;
}

export async function changePassword(params: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  ipAddress?: string;
}) {
  const res = await pool.query(
    `SELECT id, email, role, password_hash, token_version
     FROM users
     WHERE id = $1 AND deleted_at IS NULL`,
    [params.userId]
  );
  if (!res.rowCount) {
    throw Object.assign(new Error("User not found"), { statusCode: 404 });
  }
  const row = res.rows[0];

  const currentOk = await argon2.verify(
    row.password_hash,
    params.currentPassword
  );
  if (!currentOk) {
    throw Object.assign(new Error("Current password is incorrect"), {
      statusCode: 401,
    });
  }

  if (params.currentPassword === params.newPassword) {
    throw Object.assign(
      new Error("New password must be different from current password"),
      { statusCode: 400 }
    );
  }

  const strengthErr = validatePasswordStrength(params.newPassword);
  if (strengthErr) {
    throw Object.assign(new Error(strengthErr), { statusCode: 400 });
  }

  const newHash = await argon2.hash(params.newPassword, {
    type: argon2.argon2id,
  });

  const upd = await pool.query(
    `UPDATE users
     SET password_hash = $1,
         token_version = token_version + 1,
         updated_at = NOW()
     WHERE id = $2
     RETURNING token_version`,
    [newHash, params.userId]
  );

  const nextTv = Number(upd.rows[0].token_version);
  const newToken = signToken({
    id: row.id,
    email: row.email,
    role: row.role,
    tokenVersion: nextTv,
  });

  await recordAudit({
    actorId: row.id,
    actorRole: row.role,
    action: "PASSWORD_CHANGED_OTHER_SESSIONS_REVOKED",
    resourceType: "user",
    resourceId: row.id,
    ipAddress: params.ipAddress,
  });

  return {
    changed: true,
    otherSessionsSignedOut: true,
    token: newToken,
  };
}
