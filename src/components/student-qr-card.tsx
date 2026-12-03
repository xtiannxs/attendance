"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useMotionPresence } from "./use-motion-presence";
import { Download, QrCode, RefreshCw, X } from "lucide-react";
import QRCode from "qrcode";
import { api } from "@/lib/browser";
import { demoStudentQr } from "@/lib/demo";
import type { Profile, StudentQr } from "@/lib/domain";
import { SchoolLogo } from "./school-logo";
import Dialog from "./dialog";

export default function StudentQrCard({
  student,
  demo,
  onClose,
  credentials,
}: {
  student: Profile;
  demo: boolean;
  onClose?: () => void;
  credentials?: {
    username: string;
    student_id: string;
    temporary_password: string;
  };
}) {
  const managing = !!onClose;
  const [code, setCode] = useState<string | null | undefined>();
  const [image, setImage] = useState<{ code: string; url: string } | null>(
    null,
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const replacement = useMotionPresence(replacing);
  const replaceButton = useRef<HTMLButtonElement>(null);
  const wasReplacing = useRef(false);
  useLayoutEffect(() => {
    if (wasReplacing.current && !replacing)
      replaceButton.current?.focus({ preventScroll: true });
    wasReplacing.current = replacing;
  }, [replacing]);

  const refresh = useCallback(async () => {
    try {
      const result = demo
        ? demoStudentQr(student.id)
        : await api<StudentQr>(
            managing
              ? `student-qr?student_id=${encodeURIComponent(student.id)}`
              : "student-qr",
          );
      setCode(result.code);
      setError("");
    } catch (err) {
      setCode(undefined);
      setError((err as Error).message);
    }
  }, [demo, managing, student.id]);

  useEffect(() => {
    void refresh();
    if (managing) return;
    const timer = setInterval(() => void refresh(), 15000);
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [managing, refresh]);

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    void QRCode.toDataURL(code, {
      width: 560,
      margin: 4,
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (!cancelled) setImage({ code, url });
      })
      .catch(() => {
        if (!cancelled) setError("Could not display this QR code.");
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  async function issue(replace: boolean) {
    setBusy(true);
    setError("");
    try {
      const result = demo
        ? demoStudentQr(student.id, replace ? "replace" : "issue")
        : await api<StudentQr>("student-qr", {
            student_id: student.id,
            replace,
          });
      setCode(result.code);
      setReplacing(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const url = image && image.code === code ? image.url : null;
  const card = (
    <>
      <div className="section-head">
        <h2>{managing ? "Student QR code" : "My QR"}</h2>
        {onClose && (
          <button
            className="icon-button"
            data-dialog-close
            onClick={onClose}
            aria-label="Close student QR"
            disabled={busy}
          >
            <X size={20} />
          </button>
        )}
      </div>
      <p className="muted">
        {managing
          ? student.name
          : "Show this code to the camera at the school gate."}
      </p>
      {url && (
        <div className="student-qr-image">
          {managing && <SchoolLogo />}
          <img
            src={url}
            alt={
              managing
                ? `Attendance QR for ${student.name}`
                : "Your personal attendance QR"
            }
            width={260}
            height={260}
          />
          {managing && (
            <strong>
              {student.name}
              {!student.qr_only && ` · ${student.student_id}`}
            </strong>
          )}
        </div>
      )}
      {code === undefined && !error && <p role="status">Loading QR…</p>}
      {code && !url && !error && <p role="status">Preparing QR…</p>}
      {code === null && (
        <div className="student-qr-placeholder">
          <QrCode size={36} />
          <p>
            {managing
              ? "No QR has been issued for this student."
              : "Ask the school office to issue your QR."}
          </p>
        </div>
      )}
      {!managing && url && (
        <p className="tiny muted">
          Keep this code private. Ask the school office to replace a lost code.
        </p>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {error && code === undefined && (
        <button className="button secondary" onClick={() => void refresh()}>
          Try again
        </button>
      )}
      {managing && code === null && (
        <button
          className="button primary"
          disabled={busy}
          onClick={() => void issue(false)}
        >
          <QrCode size={16} /> {busy ? "Issuing…" : "Issue QR"}
        </button>
      )}
      {managing && url && (
        <div className="student-qr-actions">
          <a
            className="button secondary"
            href={url}
            download={`attendance-qr-${student.student_id}.png`}
          >
            <Download size={16} /> Download QR
          </a>
          <button
            ref={replaceButton}
            className="text-button"
            disabled={busy}
            aria-expanded={replacing}
            aria-controls="qr-replacement-confirmation"
            onClick={() => setReplacing((value) => !value)}
          >
            <RefreshCw size={14} />{" "}
            {replacing ? "Cancel replacement" : "Replace QR"}
          </button>
        </div>
      )}
      {managing && credentials && (
        <div className="qr-replace-confirm">
          <strong>Student login</strong>
          <p>Username: {credentials.username}</p>
          <p>Student ID: {credentials.student_id}</p>
          <p>
            Temporary password: <code>{credentials.temporary_password}</code>
          </p>
          <p>
            Share these details privately before closing. The student must
            change this password at first sign-in.
          </p>
        </div>
      )}
      {replacement.mounted && (
        <div
          ref={replacement.ref}
          id="qr-replacement-confirmation"
          className="qr-replace-confirm"
          inert={!replacing}
          aria-hidden={!replacing || undefined}
        >
          <p>
            The old code will stop working immediately. Give the student the new
            code.
          </p>
          <button
            className="button primary"
            disabled={busy}
            onClick={() => void issue(true)}
          >
            {busy ? "Replacing…" : "Confirm replacement"}
          </button>
          <button
            className="button ghost"
            disabled={busy}
            onClick={() => setReplacing(false)}
          >
            Cancel
          </button>
        </div>
      )}
      {onClose && (
        <footer className="student-qr-footer">
          <button
            type="button"
            className="button primary"
            data-dialog-close
            onClick={onClose}
            disabled={busy}
          >
            Done
          </button>
        </footer>
      )}
    </>
  );

  if (!managing)
    return (
      <section className="student-scan-card student-qr-card">{card}</section>
    );
  return (
    <Dialog
      className="student-qr-card"
      label="Student QR code"
      busy={busy}
      onClose={() => onClose?.()}
    >
      {card}
    </Dialog>
  );
}
