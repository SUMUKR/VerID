import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Shield, KeyRound } from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import { useAuth, User } from "../context/AuthContext";
import { ErrorState } from "../components/StateViews";

interface AuthResponse {
  user?: User;
  token?: string;
  requires2FA?: boolean;
}

export function AuthPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [needs2FA, setNeeds2FA] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { setSession } = useAuth();
  const navigate = useNavigate();

  const redirectByRole = (user: User) => {
    navigate(user.role === "admin" ? "/admin" : "/dashboard");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (mode === "register") {
        const res = await apiRequest<AuthResponse>("/api/v1/auth/register", {
          method: "POST",
          body: JSON.stringify({
            email,
            fullName,
            password,
            consentAccepted,
          }),
        });
        if (res.user && res.token) {
          setSession(res.user, res.token);
          redirectByRole(res.user);
        }
      } else {
        const res = await apiRequest<AuthResponse>("/api/v1/auth/login", {
          method: "POST",
          body: JSON.stringify({
            email,
            password,
            totpCode: needs2FA ? totpCode : undefined,
          }),
        });
        if (res.requires2FA) {
          setNeeds2FA(true);
        } else if (res.user && res.token) {
          setSession(res.user, res.token);
          redirectByRole(res.user);
        }
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Authentication failed"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="max-w-md mx-auto px-4 py-12">
      <div className="p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 shadow-sm">
        <div className="flex items-center gap-2 mb-6">
          <Shield className="w-6 h-6 text-blue-600 dark:text-blue-400" />
          <h1 className="text-xl font-bold text-navy-900 dark:text-white">
            {mode === "login" ? "Sign in to VeriID" : "Create VeriID Account"}
          </h1>
        </div>

        <div
          role="tablist"
          className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-navy-950 mb-6"
        >
          {(["login", "register"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={mode === tab}
              onClick={() => {
                setMode(tab);
                setError(null);
                setNeeds2FA(false);
              }}
              className={`py-2 text-sm font-semibold rounded-lg transition ${
                mode === tab
                  ? "bg-white dark:bg-navy-800 text-blue-700 dark:text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              {tab === "login" ? "Sign In" : "Sign Up"}
            </button>
          ))}
        </div>

        {error && (
          <div className="mb-4">
            <ErrorState message={error} />
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <div>
              <label
                htmlFor="fullName"
                className="block text-sm font-medium mb-1"
              >
                Full Name
              </label>
              <input
                id="fullName"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Alex Morgan"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
              />
            </div>
          )}

          <div>
            <label htmlFor="email" className="block text-sm font-medium mb-1">
              Email Address
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alex@example.com"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-sm font-medium mb-1"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
            />
          </div>

          {needs2FA && mode === "login" && (
            <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800">
              <label
                htmlFor="totpCode"
                className="flex items-center gap-1.5 text-sm font-semibold mb-1.5 text-blue-900 dark:text-blue-200"
              >
                <KeyRound className="w-4 h-4" />
                <span>2FA Authenticator Code</span>
              </label>
              <input
                id="totpCode"
                type="text"
                inputMode="numeric"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="123456"
                className="w-full px-3.5 py-2 rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-navy-900 text-sm"
              />
            </div>
          )}

          {mode === "register" && (
            <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                required
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                I consent to VeriID encrypting and processing my synthetic
                &ldquo;SAMPLE&rdquo; identity documents for verification, and
                understand I can request full data deletion at any time.
              </span>
            </label>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 rounded-xl bg-blue-700 hover:bg-blue-600 disabled:opacity-60 text-white font-semibold text-sm transition"
          >
            {submitting
              ? "Please wait..."
              : mode === "login"
                ? needs2FA
                  ? "Verify 2FA & Sign In"
                  : "Sign In"
                : "Create Account"}
          </button>
        </form>
      </div>
    </main>
  );
}
