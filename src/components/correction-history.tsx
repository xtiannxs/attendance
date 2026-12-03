"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { playMotion } from "@/lib/motion";
import { ShieldCheck } from "lucide-react";
import { formatTime, type Audit, type Profile } from "@/lib/domain";

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function time(value: unknown, timezone: string) {
  return typeof value === "string" && Number.isFinite(Date.parse(value))
    ? formatTime(value, timezone)
    : "—";
}

function date(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return "—";
  const parsed = new Date(value + "T12:00:00Z");
  return Number.isFinite(parsed.getTime())
    ? parsed.toLocaleDateString("en", {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      })
    : "—";
}

function lateness(value: unknown) {
  return typeof value === "boolean" ? (value ? "Late" : "On time") : "—";
}

export default function CorrectionHistory({
  entries,
  students,
  timezone,
}: {
  entries: Audit[];
  students: Profile[];
  timezone: string;
}) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(entries.length / 10));
  const currentPage = Math.min(page, pages);
  const entriesElement = useRef<HTMLDivElement>(null);
  const previousPage = useRef(currentPage);
  useLayoutEffect(() => {
    if (previousPage.current !== currentPage)
      playMotion(entriesElement.current, "update", "--motion-feedback");
    previousPage.current = currentPage;
  }, [currentPage]);
  const start = (currentPage - 1) * 10;

  return (
    <section
      className="table-card correction-history"
      aria-label="Correction history"
    >
      <div id="correction-entries" ref={entriesElement}>
        {!entries.length ? (
          <div className="empty-state">
            <ShieldCheck size={32} />
            <h3>No corrections yet</h3>
            <p>Staff-assisted entries and edits will appear here.</p>
          </div>
        ) : (
          entries.slice(start, start + 10).map((entry) => {
            const before = record(entry.before_record);
            const after = record(entry.after_record);
            const comparisons = [
              [
                "Attendance date",
                date(before?.school_date),
                date(after?.school_date),
              ],
              [
                "Time In",
                time(before?.time_in, timezone),
                time(after?.time_in, timezone),
              ],
              [
                "Time Out",
                time(before?.time_out, timezone),
                time(after?.time_out, timezone),
              ],
              ["Arrival status", lateness(before?.late), lateness(after?.late)],
            ];
            return (
              <article className="correction-entry" key={entry.id}>
                <header>
                  <div>
                    <h2>
                      {students.find(
                        (student) => student.id === entry.student_id,
                      )?.name ?? "Student record"}
                    </h2>
                    <p>{date(after?.school_date ?? before?.school_date)}</p>
                  </div>
                  <time dateTime={entry.created_at}>
                    {Number.isFinite(Date.parse(entry.created_at))
                      ? new Date(entry.created_at).toLocaleString("en", {
                          timeZone: timezone,
                          year: "numeric",
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })
                      : "Date unavailable"}
                  </time>
                </header>
                <p className="correction-reason">{entry.reason}</p>
                <p className="correction-actor">
                  Updated by {entry.actor_name || "Staff member"}
                </p>
                <details>
                  <summary>View changes</summary>
                  {!before && (
                    <p className="correction-new">
                      Attendance added by staff. No previous record.
                    </p>
                  )}
                  <div
                    className="table-scroll"
                    tabIndex={0}
                    role="region"
                    aria-label="Attendance changes, scroll horizontally to view all columns"
                  >
                    <table aria-label="Original and updated attendance">
                      <thead>
                        <tr>
                          <th scope="col">Field</th>
                          <th scope="col">Original</th>
                          <th scope="col">Updated</th>
                        </tr>
                      </thead>
                      <tbody>
                        {comparisons.map(([field, original, updated]) => (
                          <tr key={field}>
                            <th scope="row">{field}</th>
                            <td>{original}</td>
                            <td
                              className={
                                original !== updated
                                  ? "correction-changed"
                                  : undefined
                              }
                            >
                              {updated}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="correction-zone">Times shown in {timezone}.</p>
                </details>
              </article>
            );
          })
        )}
      </div>
      <footer className="table-footer">
        <span role="status" aria-live="polite">
          Showing {entries.length ? start + 1 : 0}–
          {Math.min(start + 10, entries.length)} of {entries.length} corrections
        </span>
        <nav
          className="student-pagination"
          aria-label="Correction history pagination"
        >
          <button
            type="button"
            disabled={currentPage === 1}
            aria-controls="correction-entries"
            onClick={() => setPage(currentPage - 1)}
          >
            Previous
          </button>
          <span>
            Page {currentPage} of {pages}
          </span>
          <button
            type="button"
            disabled={currentPage === pages}
            aria-controls="correction-entries"
            onClick={() => setPage(currentPage + 1)}
          >
            Next
          </button>
        </nav>
      </footer>
    </section>
  );
}
