import type { Profile } from "./domain";

// Change only for an explicitly requested replacement of the local roster.
export const rosterVersion = "oci2-2026-12-02";

// Synthetic records for automated and local demo code only.
const entries = Array.from(
  { length: 18 },
  (_, index) =>
    [
      `SAMPLE ${String(index + 1).padStart(2, "0")}, STUDENT`,
      String(index + 1).padStart(12, "0"),
    ] as const,
);

export function schoolRoster(): Profile[] {
  return entries.map(([name, lrn], index) => ({
    id: `oci2-${String(index + 1).padStart(3, "0")}`,
    student_id: `OCI2-${String(index + 1).padStart(3, "0")}`,
    name,
    lrn,
    grade: "12",
    section: "OCI 2",
    role: "student",
    qr_only: true,
    active: true,
    must_change_password: false,
    created_at: "2026-12-01T00:00:00.000Z",
  }));
}
