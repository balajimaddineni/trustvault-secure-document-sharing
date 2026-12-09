"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { LockKeyhole, ShieldCheck } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

export function AuthPanel() {
  const router = useRouter();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setErrorMessage("");
    setNotice("");

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    const supabase = createBrowserSupabaseClient();
    const result =
      mode === "sign-in"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password });

    if (result.error) {
      setBusy(false);
      setErrorMessage(result.error.message);
      return;
    }

    if (result.data.session) {
      let auditFailed = false;
      try {
        const auditResponse = await fetch("/api/audit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: mode === "sign-in" ? "login" : "signup" }),
        });
        auditFailed = !auditResponse.ok;
      } catch {
        auditFailed = true;
      }

      if (auditFailed) {
        let sessionCleared = false;
        try {
          const { error } = await supabase.auth.signOut();
          sessionCleared = !error;
        } catch {
          sessionCleared = false;
        }
        setBusy(false);
        setErrorMessage(
          sessionCleared
            ? "Could not record this authentication event. Please try again."
            : "Could not record this authentication event or clear the session. Please sign out and try again.",
        );
        return;
      }
    }

    if (mode === "sign-up" && !result.data.session) {
      setBusy(false);
      setNotice("Check your inbox to confirm your email before signing in.");
      return;
    }

    setBusy(false);
    router.replace("/");
    router.refresh();
  }

  return (
    <main className="auth-shell">
      <section className="auth-story">
        <div className="auth-brand">
          <div className="brand-mark" aria-hidden="true">
            <LockKeyhole size={21} strokeWidth={2.2} />
          </div>
          <span>Vaultline</span>
        </div>
        <div className="auth-story-copy">
          <div className="security-pill">
            <ShieldCheck size={15} />
            <span>Private by design</span>
          </div>
          <h1>Your documents.<br />Your rules.</h1>
          <p>
            Share sensitive files with confidence. Every access decision is
            checked against your permissions, not just a link.
          </p>
          <div className="auth-promise">
            <span className="promise-icon"><LockKeyhole size={16} /></span>
            <span>Private storage · Revocable access · Owner-controlled sharing</span>
          </div>
        </div>
        <div className="auth-footer">Secure document sharing for teams and people.</div>
      </section>

      <section className="auth-form-side">
        <div className="auth-form-wrap">
          <p className="eyebrow">WELCOME TO VAULTLINE</p>
          <h2>{mode === "sign-in" ? "Sign in to your account" : "Create your account"}</h2>
          <p className="auth-form-subtitle">
            {mode === "sign-in"
              ? "Enter your credentials to open your secure workspace."
              : "Start sharing documents with access you control."}
          </p>
          <form className="auth-form" onSubmit={submit}>
            <label htmlFor="email">Email address</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              required
            />
            <div className="password-label">
              <label htmlFor="password">Password</label>
              {mode === "sign-in" && <span>Protected by Supabase Auth</span>}
            </div>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
              minLength={8}
              placeholder="At least 8 characters"
              required
            />
            {errorMessage && <p className="form-message error-message">{errorMessage}</p>}
            {notice && <p className="form-message success-message">{notice}</p>}
            <button className="primary-button auth-submit" type="submit" disabled={busy}>
              {busy ? "Please wait…" : mode === "sign-in" ? "Sign in" : "Create account"}
            </button>
          </form>
          <p className="auth-switch">
            {mode === "sign-in" ? "New to Vaultline?" : "Already have an account?"}{" "}
            <button
              className="text-button"
              type="button"
              onClick={() => {
                setMode(mode === "sign-in" ? "sign-up" : "sign-in");
                setErrorMessage("");
                setNotice("");
              }}
            >
              {mode === "sign-in" ? "Create an account" : "Sign in"}
            </button>
          </p>
          <div className="auth-security-note">
            <ShieldCheck size={15} />
            <span>Files stay private until you choose to share them.</span>
          </div>
        </div>
      </section>
    </main>
  );
}
