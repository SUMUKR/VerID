import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Sun,
  Moon,
  LogOut,
  User as UserIcon,
  Lock,
  KeyRound,
  ChevronDown,
  X,
  CheckCircle2,
} from "lucide-react";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { apiRequest, ApiError } from "../lib/api";
import { ErrorState } from "./StateViews";

export function Navbar() {
  const { theme, toggleTheme } = useTheme();
  const { user, logout, refreshUser } = useAuth();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Change Password modal
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdErr, setPwdErr] = useState<string | null>(null);
  const [pwdSuccess, setPwdSuccess] = useState<string | null>(null);

  // 2FA QR modal
  const [twoFaOpen, setTwoFaOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [manualKey, setManualKey] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [twoFaErr, setTwoFaErr] = useState<string | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdErr(null);
    setPwdSuccess(null);
    setPwdSaving(true);
    try {
      const res = await apiRequest<{ token: string }>(
        "/api/v1/auth/change-password",
        {
          method: "POST",
          body: JSON.stringify({ currentPassword, newPassword }),
        }
      );
      if (res.token) {
        localStorage.setItem("verid_token", res.token);
      }
      setCurrentPassword("");
      setNewPassword("");
      setPwdSuccess(
        "Password updated. All other active sessions have been signed out."
      );
    } catch (err) {
      setPwdErr(
        err instanceof ApiError ? err.message : "Failed to change password"
      );
    } finally {
      setPwdSaving(false);
    }
  };

  const open2FASetup = async () => {
    setMenuOpen(false);
    setTwoFaErr(null);
    setTwoFaOpen(true);
    try {
      const res = await apiRequest<{ qrDataUrl: string; manualKey: string }>(
        "/api/v1/auth/2fa/setup",
        { method: "POST" }
      );
      setQrDataUrl(res.qrDataUrl);
      setManualKey(res.manualKey);
    } catch (err) {
      setTwoFaErr(
        err instanceof ApiError ? err.message : "Failed to initialize 2FA"
      );
    }
  };

  const confirm2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaErr(null);
    try {
      await apiRequest("/api/v1/auth/2fa/enable", {
        method: "POST",
        body: JSON.stringify({ code: totpCode }),
      });
      setTwoFaOpen(false);
      setQrDataUrl(null);
      setTotpCode("");
      await refreshUser();
    } catch (err) {
      setTwoFaErr(err instanceof ApiError ? err.message : "Invalid 2FA code");
    }
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-navy-900/90 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link
            to="/"
            className="flex items-center gap-2 font-bold text-lg text-navy-900 dark:text-white"
          >
            <ShieldCheck className="w-6 h-6 text-blue-600 dark:text-blue-400" />
            <span>VeriID</span>
            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200 font-semibold">
              Sample Mode
            </span>
          </Link>

          <nav aria-label="Main navigation" className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
              }
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-navy-800 transition"
            >
              {theme === "dark" ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>

            {user ? (
              <>
                <Link
                  to="/locker"
                  className="text-sm font-medium px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-navy-800"
                >
                  Mock Locker
                </Link>
                <Link
                  to={user.role === "admin" ? "/admin" : "/dashboard"}
                  className="text-sm font-medium px-3 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-navy-800"
                >
                  {user.role === "admin" ? "Admin Console" : "Dashboard"}
                </Link>

                {/* Top-right Account Menu */}
                <div className="relative" ref={menuRef}>
                  <button
                    type="button"
                    onClick={() => setMenuOpen((o) => !o)}
                    aria-expanded={menuOpen}
                    aria-haspopup="menu"
                    className="inline-flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-navy-800 hover:bg-slate-100 dark:hover:bg-navy-700 transition"
                  >
                    <UserIcon className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span className="hidden sm:inline max-w-[120px] truncate">
                      {user.fullName}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                  </button>

                  {menuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-navy-900 shadow-lg py-2 z-50"
                    >
                      <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800">
                        <p className="text-xs font-bold truncate">
                          {user.fullName}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {user.email} &middot;{" "}
                          <span className="uppercase">{user.role}</span>
                        </p>
                      </div>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setPwdErr(null);
                          setPwdSuccess(null);
                          setPwdModalOpen(true);
                        }}
                        className="w-full text-left px-4 py-2.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-navy-800 flex items-center gap-2"
                      >
                        <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                        <span>Change Password</span>
                      </button>

                      {user.totpEnabled ? (
                        <div className="px-4 py-2 text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>2FA Enabled</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={open2FASetup}
                          className="w-full text-left px-4 py-2.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-navy-800 flex items-center gap-2"
                        >
                          <KeyRound className="w-4 h-4 text-amber-500" />
                          <span>Set Up 2FA (QR Code)</span>
                        </button>
                      )}

                      <div className="border-t border-slate-100 dark:border-slate-800 mt-1 pt-1">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            logout();
                          }}
                          className="w-full text-left px-4 py-2.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2"
                        >
                          <LogOut className="w-4 h-4" />
                          <span>Sign Out</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <Link
                to="/auth"
                className="text-sm font-semibold px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-600 text-white transition"
              >
                Sign In
              </Link>
            )}
          </nav>
        </div>
      </header>

      {/* Change Password Modal */}
      {pwdModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
        >
          <div className="max-w-md w-full p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base flex items-center gap-2">
                <Lock className="w-4 h-4 text-blue-600" />
                <span>Change Password</span>
              </h2>
              <button
                type="button"
                onClick={() => setPwdModalOpen(false)}
                aria-label="Close"
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-navy-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pwdErr && <ErrorState message={pwdErr} />}
            {pwdSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs">
                {pwdSuccess}
              </div>
            )}

            <form onSubmit={handlePasswordChange} className="space-y-3">
              <div>
                <label
                  htmlFor="acctCurPwd"
                  className="block text-xs font-medium mb-1"
                >
                  Current Password
                </label>
                <input
                  id="acctCurPwd"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="acctNewPwd"
                  className="block text-xs font-medium mb-1"
                >
                  New Strong Password
                </label>
                <input
                  id="acctNewPwd"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="8+ chars, upper, lower, digit, symbol"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={pwdSaving}
                className="w-full py-2.5 rounded-xl bg-blue-700 hover:bg-blue-600 disabled:opacity-60 text-white text-xs font-semibold"
              >
                {pwdSaving
                  ? "Updating..."
                  : "Update Password & Sign Out Other Sessions"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 2FA Setup Modal */}
      {twoFaOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
        >
          <div className="max-w-md w-full p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-blue-600" />
                <span>Set Up Two-Factor Authentication</span>
              </h2>
              <button
                type="button"
                onClick={() => setTwoFaOpen(false)}
                aria-label="Close"
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-navy-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {twoFaErr && <ErrorState message={twoFaErr} />}
            {qrDataUrl && (
              <div className="flex flex-col items-center gap-3">
                <img
                  src={qrDataUrl}
                  alt="2FA QR Code"
                  className="w-44 h-44 rounded-xl bg-white p-2 border"
                />
                <p className="text-xs text-slate-500 text-center break-all">
                  Manual key: <code>{manualKey}</code>
                </p>
              </div>
            )}

            <form onSubmit={confirm2FA} className="flex gap-2">
              <input
                type="text"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="Enter 6-digit code"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-600 text-white text-xs font-semibold"
              >
                Verify &amp; Enable
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
