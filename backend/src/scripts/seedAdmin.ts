import argon2 from "argon2";
import { pool } from "../db/pool.js";
import { logger } from "../utils/logger.js";

async function seedAdmin() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const fullName = process.env.ADMIN_NAME?.trim() || "VeriID Administrator";

  if (!email || !password) {
    throw new Error(
      "ADMIN_EMAIL and ADMIN_PASSWORD must be set in the environment."
    );
  }

  const passwordHash = await argon2.hash(password, {
    type: argon2.argon2id,
  });

  // Never create a second admin: if target email exists, promote/update it and remove any other admin.
  const targetUser = await pool.query(
    "SELECT id FROM users WHERE email = $1 LIMIT 1",
    [email]
  );

  if (targetUser.rowCount && targetUser.rowCount > 0) {
    const targetId = targetUser.rows[0].id;
    await pool.query(
      `UPDATE users
       SET full_name = $1,
           password_hash = $2,
           role = 'admin',
           deleted_at = NULL,
           updated_at = NOW()
       WHERE id = $3`,
      [fullName, passwordHash, targetId]
    );
    await pool.query(
      `DELETE FROM users WHERE role = 'admin' AND id <> $1`,
      [targetId]
    );
  } else {
    const existingAdmin = await pool.query(
      "SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1"
    );
    if (existingAdmin.rowCount && existingAdmin.rowCount > 0) {
      await pool.query(
        `UPDATE users
         SET email = $1,
             full_name = $2,
             password_hash = $3,
             deleted_at = NULL,
             updated_at = NOW()
         WHERE id = $4`,
        [email, fullName, passwordHash, existingAdmin.rows[0].id]
      );
    } else {
      await pool.query(
        `INSERT INTO users (email, full_name, password_hash, role, consent_given_at)
         VALUES ($1, $2, $3, 'admin', NOW())`,
        [email, fullName, passwordHash]
      );
    }
  }

  logger.info("Single admin user synced", { email });
  await pool.end();
}

seedAdmin().catch((err) => {
  logger.error("Failed to seed admin", {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
