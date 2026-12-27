import { pool } from "../db/pool.js";
import { logger } from "../utils/logger.js";

async function reset2fa() {
  const email = (
    process.argv[2] ||
    process.env.ADMIN_EMAIL ||
    "jrohangowda@gmail.com"
  )
    .trim()
    .toLowerCase();

  const res = await pool.query(
    `UPDATE users
     SET totp_enabled = FALSE,
         totp_secret_enc = NULL,
         updated_at = NOW()
     WHERE email = $1 AND deleted_at IS NULL
     RETURNING id, email, role`,
    [email]
  );

  if (!res.rowCount) {
    throw new Error(`No active user found with email ${email}`);
  }

  logger.info("2FA reset locally (password preserved)", res.rows[0]);
  await pool.end();
}

reset2fa().catch((err) => {
  logger.error("Failed to reset 2FA", {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
