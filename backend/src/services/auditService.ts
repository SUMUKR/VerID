import { pool } from "../db/pool.js";
import { logger } from "../utils/logger.js";

export interface AuditInput {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

/** Appends an immutable record to audit_logs. */
export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO audit_logs
        (actor_id, actor_role, action, resource_type, resource_id, ip_address, metadata_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        input.actorId ?? null,
        input.actorRole ?? null,
        input.action,
        input.resourceType,
        input.resourceId ?? null,
        input.ipAddress ?? null,
        JSON.stringify(input.metadata ?? {}),
      ]
    );
  } catch (err) {
    logger.error("Failed to write audit log", {
      action: input.action,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
