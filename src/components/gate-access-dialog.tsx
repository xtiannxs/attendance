"use client";
import { useRef, useState } from "react";
import Dialog from "./dialog";
import { X } from "lucide-react";

export default function GateAccessDialog({
  exiting,
  onClose,
  onConfirm,
}: {
  exiting: boolean;
  onClose: () => void;
  onConfirm: (password: string) => Promise<void>;
}) {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      className="student-form"
      labelledBy="gate-access-title"
      busy={busy}
      onClose={onClose}
    >
      <div className="section-head">
        <h2 id="gate-access-title">
          {exiting ? "Exit scanning mode" : "Start scanning?"}
        </h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close gate confirmation"
          disabled={busy}
          data-dialog-close
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>
      <p className="muted">
        {exiting
          ? "Enter your administrator password to return to the dashboard."
          : "Open the gate camera. Your administrator password will be required to return to the dashboard."}
      </p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (inFlight.current) return;
          const password = String(
            new FormData(event.currentTarget).get("password") ?? "",
          );
          inFlight.current = true;
          setBusy(true);
          setError("");
          try {
            await onConfirm(password);
          } catch (err) {
            setError((err as Error).message);
          } finally {
            inFlight.current = false;
            setBusy(false);
          }
        }}
      >
        {exiting && (
          <label>
            Administrator password
            <input
              name="password"
              type="password"
              required
              maxLength={100}
              autoComplete="current-password"
              autoFocus
              disabled={busy}
            />
          </label>
        )}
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
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy
              ? "Please wait…"
              : exiting
                ? "Unlock dashboard"
                : "Start scanning"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
