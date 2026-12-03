"use client";

import { useRef, useState } from "react";
import Dialog from "./dialog";
import { X } from "lucide-react";
import { lrnPattern, type ManualStudent, type Profile } from "@/lib/domain";
import { formatStudentName, studentNameFields } from "@/lib/student-name";

export default function StudentForm({
  student,
  onClose,
  onSave,
}: {
  student?: Profile;
  onClose: () => void;
  onSave: (input: ManualStudent & { request_id: string }) => Promise<void>;
}) {
  const requestId = useRef(crypto.randomUUID());
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const names = studentNameFields(student?.name);

  return (
    <Dialog
      className="student-form"
      labelledBy="student-form-title"
      busy={busy}
      onClose={onClose}
    >
      <div className="section-head">
        <h2 id="student-form-title">
          {student ? "Edit student" : "Add student"}
        </h2>
        <button
          className="icon-button"
          aria-label="Close student form"
          data-dialog-close
          onClick={onClose}
          disabled={busy}
        >
          <X size={18} />
        </button>
      </div>
      <p className="muted">
        {student
          ? student.name
          : "Saving creates a student login and a personal attendance QR."}
      </p>
      {student && !student.name.includes(",") && (
        <p className="muted tiny">
          Enter this student's last name and first name separately to use the
          standard name format.
        </p>
      )}
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (submitting.current) return;
          const data = new FormData(event.currentTarget);
          const read = (key: string) => String(data.get(key) ?? "").trim();
          let name: string;
          try {
            name = formatStudentName({
              lastName: read("last_name"),
              firstName: read("first_name"),
              middleInitial: read("middle_initial"),
            });
          } catch (err) {
            setError((err as Error).message);
            return;
          }
          const input = {
            request_id: requestId.current,
            name,
            lrn: read("lrn"),
            grade: read("grade"),
            section: read("section"),
          };
          if (
            !input.name ||
            (input.lrn
              ? !lrnPattern.test(input.lrn)
              : !student || student.qr_only)
          ) {
            setError("Enter the student's full name and 12-digit LRN.");
            return;
          }
          if (!input.grade || !input.section) {
            setError("Enter the student's grade and section.");
            return;
          }
          setBusy(true);
          submitting.current = true;
          setError("");
          try {
            await onSave(input);
          } catch (err) {
            setError((err as Error).message);
          } finally {
            submitting.current = false;
            setBusy(false);
          }
        }}
      >
        <label>
          First name
          <input
            name="first_name"
            required
            maxLength={100}
            defaultValue={names.firstName}
            autoComplete="off"
            autoFocus
          />
        </label>
        <label>
          Last name
          <input
            name="last_name"
            required
            maxLength={100}
            defaultValue={names.lastName}
            autoComplete="off"
          />
        </label>
        <label>
          Middle initial (optional)
          <input
            name="middle_initial"
            maxLength={4}
            defaultValue={names.middleInitial}
            aria-describedby="middle-initial-help"
            autoComplete="off"
          />
          <small id="middle-initial-help">
            Enter one letter, such as N. Leave blank if the student has no
            middle initial.
          </small>
        </label>
        <label>
          Learner Reference Number (LRN)
          <input
            name="lrn"
            type="text"
            inputMode="numeric"
            pattern="[0-9]{12}"
            aria-describedby="lrn-help"
            defaultValue={student?.lrn ?? ""}
            required={!student || student.qr_only}
            maxLength={12}
          />
          <small id="lrn-help">
            Enter all 12 digits, including any leading zeros.
          </small>
        </label>
        <div className="form-grid">
          <label>
            Grade
            <input
              name="grade"
              required
              maxLength={30}
              defaultValue={student?.grade ?? ""}
            />
          </label>
          <label>
            Section
            <input
              name="section"
              required
              maxLength={40}
              defaultValue={student?.section ?? ""}
            />
          </label>
        </div>
        {!student && (
          <p className="muted tiny">
            Login details will appear after saving. Share them privately with
            the student.
          </p>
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
            data-dialog-close
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy
              ? "Saving…"
              : student
                ? "Save changes"
                : "Add student and issue QR"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
