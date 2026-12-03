"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { Profile } from "@/lib/domain";
import { api } from "@/lib/browser";
import Dialog from "./dialog";

export default function ResetPasswordDialog({
  student,
  onClose,
  onReset,
}: {
  student: Profile;
  onClose: () => void;
  onReset: () => void;
}) {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const credentialField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (password) credentialField.current?.focus();
  }, [password]);
  return (
    <Dialog
      className="student-form reset-password-dialog"
      labelledBy="reset-password-title"
      busy={busy}
      onClose={onClose}
    >
      <div className="section-head">
        <h2 id="reset-password-title">
          {password ? "Temporary password ready" : "Reset student password"}
        </h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close password reset"
          disabled={busy}
          data-dialog-close
        >
          <X size={20} />
        </button>
      </div>
      <p>
        <strong>{student.name}</strong>
        <br />
        <span className="muted">Student ID: {student.student_id ?? "—"}</span>
      </p>
      {password ? (
        <>
          <p className="muted">
            Share this temporary password privately with the student. They must
            change it when they sign in.
          </p>
          <label htmlFor="temporary-reset-password">Temporary password</label>
          <input
            ref={credentialField}
            id="temporary-reset-password"
            type={visible ? "text" : "password"}
            value={password}
            readOnly
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="none"
            onFocus={(event) => event.currentTarget.select()}
          />
          <div className="student-form-actions">
            <button
              type="button"
              className="button secondary"
              aria-pressed={visible}
              onClick={() => setVisible(!visible)}
            >
              {visible ? "Hide password" : "Show password"}
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={async () => {
                setError("");
                try {
                  await navigator.clipboard.writeText(password);
                  setCopied(true);
                } catch {
                  setError(
                    "Copy is unavailable. Show the password, then select and copy it manually.",
                  );
                }
              }}
            >
              Copy password
            </button>
          </div>
          <p className="muted" role="status">
            {copied
              ? "Password copied. Share it privately and clear your clipboard afterward."
              : "This password will not be shown again after you close this dialog."}
          </p>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className="student-form-actions">
            <button type="button" className="button primary" data-dialog-close>
              Done
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (inFlight.current) return;
            const form = event.currentTarget;
            const adminPassword = String(
              new FormData(form).get("admin_password") ?? "",
            );
            inFlight.current = true;
            setBusy(true);
            setError("");
            try {
              const result = await api<{ temporary_password: string }>(
                "students/reset-password",
                { student_id: student.id, admin_password: adminPassword },
              );
              setPassword(result.temporary_password);
              onReset();
            } catch (err) {
              setError(
                (err as Error).message ||
                  "Could not confirm the reset. Retry and confirm it succeeds before sharing the temporary password.",
              );
            } finally {
              form.reset();
              inFlight.current = false;
              setBusy(false);
            }
          }}
        >
          <p className="muted">
            Verify the student’s identity using school records before
            continuing. This resets their password to their lowercase last name,
            without spaces, followed by 123. They must change it at their next
            sign-in. Their QR code and attendance stay unchanged.
          </p>
          <label>
            Administrator password
            <input
              name="admin_password"
              type="password"
              required
              maxLength={100}
              autoComplete="current-password"
              disabled={busy}
            />
          </label>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className="student-form-actions">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              data-dialog-close
            >
              Cancel
            </button>
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? "Resetting password…" : "Reset temporary password"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
