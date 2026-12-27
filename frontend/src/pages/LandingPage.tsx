import { Link } from "react-router-dom";
import {
  ShieldCheck,
  ScanLine,
  FileCheck2,
  AlertOctagon,
  Lock,
  ArrowRight,
} from "lucide-react";

const MODULES = [
  {
    icon: ScanLine,
    title: "Image Quality & OCR",
    desc: "Deskew, denoise, blur/glare/crop checks, and Tesseract field extraction with per-field confidence.",
  },
  {
    icon: FileCheck2,
    title: "Document Authentication",
    desc: "Ed25519 signature, SHA-256 hash, and signed QR verification recorded in a hash-chained ledger.",
  },
  {
    icon: AlertOctagon,
    title: "Fraud & Identity Signals",
    desc: "ELA, copy-move, metadata warnings, selfie-to-ID face matching, and a 0–100 risk score.",
  },
  {
    icon: Lock,
    title: "Privacy & Selective QR",
    desc: "AES-256-GCM encryption at rest, masked IDs, 2FA, audit logs, and consent-based QR claims.",
  },
];

export function LandingPage() {
  return (
    <main className="max-w-6xl mx-auto px-4 py-12 sm:py-20">
      <section className="text-center max-w-3xl mx-auto">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200 text-xs font-semibold mb-6">
          <ShieldCheck className="w-4 h-4" />
          <span>Open-Source Digital Identity &amp; Document Verification</span>
        </div>

        <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-navy-900 dark:text-white mb-5">
          Verify Documents with{" "}
          <span className="text-blue-600 dark:text-blue-400">
            Cryptographic Trust
          </span>{" "}
          &amp; Privacy
        </h1>

        <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 mb-8">
          VeriID combines computer-vision quality checks, digital signature
          authentication, probabilistic fraud signals, and consent-based QR
          sharing—while keeping sensitive identity data encrypted.
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            to="/auth"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-blue-700 hover:bg-blue-600 text-white font-semibold shadow-sm transition"
          >
            <span>Get Started</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
          <a
            href="#modules"
            className="w-full sm:w-auto inline-flex items-center justify-center px-6 py-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-navy-800 font-semibold transition"
          >
            Explore Architecture
          </a>
        </div>

        <p className="mt-6 text-xs text-slate-500 dark:text-slate-400">
          Notice: Uses synthetic &ldquo;SAMPLE&rdquo; documents and faces only.
          Simulated registry and heuristic fraud signals are clearly labeled and
          never claimed to be 100% accurate.
        </p>
      </section>

      <section
        id="modules"
        className="mt-16 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5"
      >
        {MODULES.map((m) => (
          <article
            key={m.title}
            className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-900 shadow-sm"
          >
            <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-900/40 flex items-center justify-center text-blue-700 dark:text-blue-400 mb-4">
              <m.icon className="w-5 h-5" />
            </div>
            <h2 className="font-bold text-base mb-2 text-navy-900 dark:text-white">
              {m.title}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {m.desc}
            </p>
          </article>
        ))}
      </section>
    </main>
  );
}
