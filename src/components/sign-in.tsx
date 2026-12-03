"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { X, CircleAlert } from "lucide-react";
import { schoolName } from "@/lib/domain";
import AttendanceLanding from "./attendance-landing";
import { SchoolLogo } from "./school-logo";
import Dialog from "./dialog";
import { returnToAttendanceHome } from "./public-sign-in-link";
import { signInMessage } from "@/lib/sign-in-message";

export default function SignIn({
  configured,
  checkingSession = false,
  sessionError,
  onLogin,
}: {
  configured: boolean;
  checkingSession?: boolean;
  sessionError?: string;
  onLogin: (identifier: string, password: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const formError = error ?? sessionError;
  const router = useRouter();
  useEffect(() => {
    router.prefetch("/");
  }, [router]);

  return (
    <div
      className="school-public sign-in-page"
      data-checking={checkingSession || undefined}
    >
      <div className="sign-in-backdrop" aria-hidden="true" inert>
        <AttendanceLanding backdrop />
      </div>
      <main className="sign-in-layout">
        {checkingSession ? (
          <p className="session-check-status" role="status">
            Checking your session…
          </p>
        ) : (
          <Dialog
            className="sign-in-card"
            labelledBy="sign-in-title"
            busy={busy}
            onClose={() => {
              returnToAttendanceHome();
              router.push("/", { scroll: false });
            }}
          >
            <button
              type="button"
              className="sign-in-close"
              disabled={busy}
              data-dialog-close
              aria-label="Close sign-in and return to attendance home"
            >
              <X size={20} aria-hidden="true" />
            </button>
            <header className="sign-in-heading">
              <SchoolLogo decorative />
              <p className="sign-in-school">{schoolName}</p>
              <h1 id="sign-in-title">Sign in to student attendance</h1>
            </header>
            <form
              aria-busy={busy}
              aria-describedby={configured ? undefined : "sign-in-availability"}
              onSubmit={async (event) => {
                event.preventDefault();
                if (submitting.current || !configured) return;
                const form = new FormData(event.currentTarget);
                const identifier = String(form.get("identifier")).trim();
                submitting.current = true;
                setBusy(true);
                setError("");
                try {
                  await onLogin(identifier, String(form.get("password")));
                } catch (err) {
                  setError(signInMessage(err, identifier));
                } finally {
                  submitting.current = false;
                  setBusy(false);
                }
              }}
            >
              {!configured && (
                <p id="sign-in-availability" className="sign-in-availability">
                  School sign-in is unavailable. Contact the school office for
                  help.
                </p>
              )}
              <label htmlFor="school-identifier">
                Student name or Student ID
              </label>
              <input
                id="school-identifier"
                name="identifier"
                type="text"
                aria-describedby={`sign-in-name-help${formError ? " sign-in-error" : ""}`}
                maxLength={254}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                disabled={!configured}
              />
              <p className="tiny muted" id="sign-in-name-help">
                Enter your last name followed by your first name, for example{" "}
                <strong>Dela Cruz Juan</strong>, or use your Student ID. Leave
                out your middle initial.
              </p>
              <label htmlFor="school-password">Password</label>
              <div className="password-field">
                <input
                  id="school-password"
                  name="password"
                  aria-describedby={formError ? "sign-in-error" : undefined}
                  maxLength={100}
                  required
                  disabled={!configured}
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  autoCapitalize="none"
                  spellCheck={false}
                />
                <button
                  type="button"
                  disabled={!configured}
                  aria-controls="school-password"
                  onClick={() => setShowPassword((shown) => !shown)}
                >
                  {showPassword ? "Hide password" : "Show password"}
                </button>
              </div>
              {formError && (
                <div
                  id="sign-in-error"
                  className="sign-in-error"
                  role="alert"
                  aria-atomic="true"
                >
                  <CircleAlert size={18} aria-hidden="true" />
                  <div>
                    <strong>Sign-in failed</strong>
                    <p>{formError}</p>
                  </div>
                </div>
              )}
              <button
                type="submit"
                className="button primary full public-button"
                disabled={busy || !configured}
              >
                {busy ? "Signing in…" : "Sign in"}
              </button>
            </form>
            <p className="password-help">
              Contact the school office if you need to reset your password.
            </p>
          </Dialog>
        )}
      </main>
    </div>
  );
}
