import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";

export type UserRole = "user" | "admin";

export interface AuthPayload {
  sub: string;
  email: string;
  role: UserRole;
  tv?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

/** Verifies Bearer JWT and checks token_version so password changes sign out other sessions. */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or invalid authorization token" });
    return;
  }

  const token = header.slice(7);
  try {
    const decoded = jwt.verify(token, env.jwtSecret) as AuthPayload;
    const dbRes = await pool.query(
      "SELECT token_version FROM users WHERE id = $1 AND deleted_at IS NULL",
      [decoded.sub]
    );
    if (!dbRes.rowCount) {
      res.status(401).json({ error: "Account not found or deactivated" });
      return;
    }
    const currentTv = Number(dbRes.rows[0].token_version ?? 1);
    if ((decoded.tv ?? 1) !== currentTv) {
      res.status(401).json({
        error: "Session expired because your password was changed. Please sign in again.",
      });
      return;
    }
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: "Token expired or invalid" });
  }
}

/** Restricts endpoint access to specific roles ('user' or 'admin'). */
export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: "Insufficient permissions" });
      return;
    }
    next();
  };
}
