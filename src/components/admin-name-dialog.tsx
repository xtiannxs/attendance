"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";
import Dialog from "./dialog";
import { ApiError } from "@/lib/browser";

export default function AdminNameDialog({
  name,
  onSave,
  onClose,
}: {
  name: string;
  onSave: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  return (
    <Dialog
      className="student-form"
      labelledBy="admin-name-title"
      busy={busy}
      onClose={onClose}
    >
      <div className="section-head">
        <h2 id="admin-name-title">Edit administrator name</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close name editor"
          data-dialog-close
          disabled={busy}
        >
          <X size={20} />
        </button>
      </div>
      <p className="muted">
        Update the name shown in your account. Your sign-in details stay
        unchanged.
      </p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (submitting.current) return;
          const value = String(
            new FormData(event.currentTarget).get("name") ?? "",
          ).trim();
          if (!value) {
            setError("Enter your display name.");
            return;
          }
          submitting.current = true;
          setBusy(true);
          setError("");
          try {
            await onSave(value);
            onClose();
          } catch (error) {
            setError(
              error instanceof ApiError
                ? error.message
                : "Could not save your name. Check your connection and try again.",
            );
          } finally {
            submitting.current = false;
            setBusy(false);
          }
        }}
      >
        <label>
          Display name
          <input
            name="name"
            type="text"
            defaultValue={name}
            required
            maxLength={100}
            autoComplete="name"
            autoFocus
            disabled={busy}
            aria-describedby={error ? "admin-name-error" : undefined}
          />
        </label>
        {error && (
          <p id="admin-name-error" className="error-text" role="alert">
            {error}
          </p>
        )}
        <div className="student-form-actions">
          <button
            type="button"
            className="button secondary"
            data-dialog-close
            disabled={busy}
          >
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
