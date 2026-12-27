import fs from "node:fs";
import path from "node:path";

const API = "http://localhost:4000";
const LOCKER_KEY = process.env.LOCKER_API_KEY;
if (!LOCKER_KEY) throw new Error("Set LOCKER_API_KEY in environment");

async function req(p, opts = {}) {
  const res = await fetch(`${API}${p}`, opts);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function main() {
  // 1. Admin login after local 2FA reset (returns token directly, totpEnabled=false, QR setup available)
  const adminLogin = await req("/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    }),
  });
  if (adminLogin.status !== 200 || !adminLogin.data.token) {
    throw new Error("Admin login after 2FA reset failed: " + JSON.stringify(adminLogin));
  }
  const adminToken = adminLogin.data.token;
  console.log("[PASS] Admin login after 2FA reset ok (totpEnabled:", adminLogin.data.user.totpEnabled, ")");

  // Verify 2FA QR setup endpoint works for admin
  const qrRes = await req("/api/v1/auth/2fa/setup", {
    method: "POST",
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  if (qrRes.status !== 200 || !qrRes.data.qrDataUrl?.startsWith("data:image/png")) {
    throw new Error("2FA QR setup failed");
  }
  console.log("[PASS] 2FA QR setup ready for jrohangowda@gmail.com");

  // 2. Test automatic verification statuses via Locker + Document APIs
  const uEmail = `auto_${Date.now()}@example.com`;
  const reg = await req("/api/v1/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: uEmail,
      fullName: "Auto Tester",
      password: "Password123!",
      consentAccepted: true,
    }),
  });
  if (reg.status !== 201) throw new Error("User register failed");
  const userToken = reg.data.token;

  const selfieBuf = fs.readFileSync("/tmp/sample_docs/sample_selfie.png");
  const cases = [
    ["auth_cases/01_genuine_signed.png", "VERIFIED", true],
    ["auth_cases/02_fake_forged_sig.png", "REJECTED", false],
    ["auth_cases/03_fake_altered_text.png", "REJECTED", false],
    ["auth_cases/04_fake_revoked.png", "REJECTED", false],
    ["auth_cases/07_unsigned_registry_match.png", "NOT_AUTHENTICATED", false],
    ["sample_blurred.png", "RETAKE", false],
  ];

  const createdIds = [];
  for (const [relPath, expStatus, expAccepted] of cases) {
    const docBuf = fs.readFileSync(path.join("/tmp/sample_docs", relPath));
    const form = new FormData();
    form.append("docType", "SAMPLE_NATIONAL_ID");
    form.append("document", new Blob([docBuf], { type: "image/png" }), path.basename(relPath));
    form.append("selfie", new Blob([selfieBuf], { type: "image/png" }), "selfie.png");

    const r = await req("/api/v1/locker/screen", {
      method: "POST",
      headers: { "X-Locker-Api-Key": LOCKER_KEY },
      body: form,
    });
    if (r.status !== 200) throw new Error(`Locker screen failed for ${relPath}: ${JSON.stringify(r)}`);
    createdIds.push(r.data.documentId);
    console.log(
      `[AUTO] ${path.basename(relPath).padEnd(32)} | status=${r.data.status.padEnd(18)} | locker=${String(r.data.acceptedIntoLocker).padEnd(5)} | risk=${r.data.riskScore}`
    );
    if (r.data.status !== expStatus || r.data.acceptedIntoLocker !== expAccepted) {
      throw new Error(`Expected ${expStatus}/${expAccepted} for ${relPath}, got ${r.data.status}/${r.data.acceptedIntoLocker}`);
    }
  }

  // 3. Verify Admin only handles appeals and views reports (reviews queue is empty)
  const qRes = await req("/api/v1/admin/queue", {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  if (qRes.status !== 200 || (qRes.data.reviews?.length ?? 0) !== 0) {
    throw new Error("Admin reviews queue must be empty (fully automatic verification)");
  }
  const ovRes = await req("/api/v1/admin/overview", {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  if (ovRes.status !== 200 || !ovRes.data.statusCounts) {
    throw new Error("Admin reports overview failed");
  }
  console.log("[PASS] Admin reports & empty review queue verified:", ovRes.data.statusCounts);

  // 4. Verify Change Password signs out other sessions
  const login2 = await req("/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: uEmail, password: "Password123!" }),
  });
  const otherToken = login2.data.token;
  const cpOk = await req("/api/v1/auth/change-password", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${userToken}`,
    },
    body: JSON.stringify({
      currentPassword: "Password123!",
      newPassword: "NewStrongPassword#2026",
    }),
  });
  if (cpOk.status !== 200) throw new Error("Change password failed");
  const checkOther = await req("/api/v1/auth/me", {
    headers: { Authorization: `Bearer ${otherToken}` },
  });
  if (checkOther.status !== 401) throw new Error("Other session must be signed out");
  console.log("[PASS] Change Password + other-session signout verified");
}

main().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
