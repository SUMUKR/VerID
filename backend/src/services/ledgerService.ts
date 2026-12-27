import { PoolClient } from "pg";
import { sha256Hex } from "../utils/crypto.js";

const GENESIS_HASH = "0".repeat(64);

/**
 * Appends a tamper-evident hash-chained entry inside an active transaction
 * using row-level locking on the latest ledger entry.
 */
export async function appendLedgerEntry(
  client: PoolClient,
  params: {
    documentId: string;
    eventType: "VERIFIED" | "REVOKED" | "APPEAL_RESOLVED";
    payload: Record<string, unknown>;
  }
) {
  const prevRes = await client.query(
    `SELECT entry_hash
     FROM ledger_entries
     ORDER BY seq_num DESC
     LIMIT 1
     FOR UPDATE`
  );

  const prevHash: string = prevRes.rows[0]?.entry_hash ?? GENESIS_HASH;
  const payloadHash = sha256Hex(JSON.stringify(params.payload));
  const ts = new Date().toISOString();
  const entryHash = sha256Hex(
    `${prevHash}:${params.documentId}:${params.eventType}:${payloadHash}:${ts}`
  );

  const inserted = await client.query(
    `INSERT INTO ledger_entries
      (document_id, event_type, payload_hash, prev_hash, entry_hash, created_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING seq_num, entry_hash, prev_hash, event_type, created_at`,
    [
      params.documentId,
      params.eventType,
      payloadHash,
      prevHash,
      entryHash,
      ts,
    ]
  );

  return inserted.rows[0];
}
