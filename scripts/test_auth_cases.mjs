// End-to-end verification of all 7 auth cases, Mock Registry, and Proceed to Next Step gate
import fs from "node:fs";
import path from "node:path";

const API = "http://localhost:4000";

async function req(p, opts = {}) {
  const res = await fetch(`${API}${p}`, opts);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function pollDoc(docId, token) {
  for (let i = 0; i < 30; i++) {
    const r = await req(`/api/v1/documents/${docId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const st = r.data?.document?.status;
    if (st && st !== "QUEUED" && st !== "PROCESSING") {
      return r.data.document;
    }
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  throw new Error(`Timed out waiting for document ${docId}`);
}

async function main() {
  const email = `e2e_${Date.now()}@example.com`;
  const reg = await req("/api/v1/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      fullName: "E2E Tester",
      password: "Password123!",
      consentAccepted: true,
    }),
  });
  if (reg.status !== 201) throw new Error("Register failed: " + JSON.stringify(reg));
  const userToken = reg.data.token;

  const adminLogin = await req("/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    }),
  });
  if (adminLogin.status !== 200) throw new Error("Admin login failed: " + JSON.stringify(adminLogin));
  const adminToken = adminLogin.data.token;

  const selfieBuf = fs.readFileSync("/tmp/sample_docs/sample_selfie.png");
  const cases = [
    ["01_genuine_signed.png", "VERIFIED", true],
    ["02_fake_forged_sig.png", "REJECTED", false],
    ["03_fake_altered_text.png", "REJECTED", false],
    ["04_fake_revoked.png", "REJECTED", false],
    ["05_fake_stolen.png", "REJECTED", false],
    ["06_fake_expired.png", "REJECTED", false],
    ["07_unsigned_registry_match.png", "NEEDS_REVIEW", false],
  ];

  const docIds = {};
  for (const [file, expectedStatus, expectedNextStep] of cases) {
    const docBuf = fs.readFileSync(path.join("/tmp/sample_docs/auth_cases", file));
    const form = new FormData();
    form.append("docType", "SAMPLE_NATIONAL_ID");
    form.append("consentAccepted", "true");
    form.append("documents", new Blob([docBuf], { type: "image/png" }), file);
    form.append("selfie", new Blob([selfieBuf], { type: "image/png" }), "selfie.png");

    const up = await req("/api/v1/documents", {
      method: "POST",
      headers: { Authorization: `Bearer ${userToken}` },
      body: form,
    });
    if (up.status !== 202) throw new Error(`Upload failed for ${file}: ${JSON.stringify(up)}`);
    const docId = up.data.document.id;
    docIds[file] = docId;

    const doc = await pollDoc(docId, userToken);
    const nextRes = await req(`/api/v1/documents/${docId}/next-step`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const nextAllowed = nextRes.status === 200;

    console.log(
      `[CASE] ${file.padEnd(32)} | status=${doc.status.padEnd(12)} | nextStep=${String(nextAllowed).padEnd(5)} | reason=${doc.decisionReason}`
    );

    if (doc.status !== expectedStatus) {
      throw new Error(`Expected ${expectedStatus} for ${file}, got ${doc.status}`);
    }
    if (nextAllowed !== expectedNextStep) {
      throw new Error(`Expected nextStep=${expectedNextStep} for ${file}, got ${nextRes.status}`);
    }
  }

  // Test Admin approving the unsigned document -> unlocks Proceed to Next Step
  const unsignedId = docIds["07_unsigned_registry_match.png"];
  const approveRes = await req(`/api/v1/admin/documents/${unsignedId}/decision`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      decision: "APPROVE",
      notes: "Verified manually by admin",
    }),
  });
  if (approveRes.status !== 200) throw new Error("Admin approve failed");

  const nextAfterAdmin = await req(`/api/v1/documents/${unsignedId}/next-step`, {
    headers: { Authorization: `Bearer ${userToken}` },
  });
  console.log(`[PASS] Unsigned doc after Admin APPROVE: status=${approveRes.data.status}, nextStepAllowed=${nextAfterAdmin.status === 200}`);
  if (nextAfterAdmin.status !== 200) throw new Error("Next step should be allowed after Admin APPROVE");

  // Clean up test documents so user's workspace stays tidy
  for (const id of Object.values(docIds)) {
    await req(`/api/v1/documents/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${userToken}` },
    });
  }
  console.log("[PASS] All 7 cases + Admin approval + Next Step enforcement verified!");
}

main().catch((err) => {
  console.error("E2E FAILED:", err);
  process.exit(1);
});
