import test from "node:test";
import assert from "node:assert/strict";
import {
  sortAttendanceRows,
  type Profile,
  type Attendance,
} from "../src/lib/domain";

const row = (name: string, studentId: string, timeIn?: string) => ({
  p: {
    id: studentId,
    student_id: studentId,
    name,
    grade: "12",
    section: "OCI 2",
    role: "student",
    active: true,
    must_change_password: false,
  } as Profile,
  a: timeIn
    ? ({
        id: `entry-${studentId}`,
        student_id: studentId,
        school_date: "2026-12-03",
        time_in: timeIn,
        time_out: null,
        late: false,
        in_code: "IN",
        out_code: null,
      } as Attendance)
    : undefined,
});

test("first arrivals precede unscanned students, using actual instants rather than clock labels", () => {
  const rows = [
    row("UMALI, KARYLLE", "OCI2-018"),
    row("BATHAN, GERALENE", "OCI2-003", "2026-12-02T23:06:00Z"),
    row("AGUILAR, HENEESSY", "OCI2-001"),
    row("AMIDO, STEPHANIE", "OCI2-002", "2026-12-03T07:05:00+08:00"),
  ];
  const before = structuredClone(rows);
  assert.deepEqual(
    sortAttendanceRows(rows, "first-arrival").map((row) => row.p.student_id),
    ["OCI2-002", "OCI2-003", "OCI2-001", "OCI2-018"],
  );
  assert.deepEqual(rows, before);
  assert.deepEqual(
    sortAttendanceRows(rows, "az").map((row) => row.p.student_id),
    ["OCI2-001", "OCI2-002", "OCI2-003", "OCI2-018"],
  );
});

test("equal timestamps and an unscanned roster have consistent name and Student ID order", () => {
  const time = "2026-12-02T23:00:00Z";
  const rows = [
    row("SANTOS, ANA", "S-2", time),
    row("AMIDO, STEPHANIE", "S-3", time),
    row("SANTOS, ANA", "S-1", time),
  ];
  assert.deepEqual(
    sortAttendanceRows(rows, "first-arrival").map((row) => row.p.student_id),
    ["S-3", "S-1", "S-2"],
  );
  assert.deepEqual(
    sortAttendanceRows(
      rows.map((row) => ({ ...row, a: undefined })),
      "first-arrival",
    ).map((row) => row.p.student_id),
    ["S-3", "S-1", "S-2"],
  );
  assert.deepEqual(sortAttendanceRows([], "first-arrival"), []);
});

test("Time Out does not change arrival order, while corrected Time In does", () => {
  const amido = row("AMIDO, STEPHANIE", "OCI2-002", "2026-12-02T23:00:00Z");
  const bathan = row("BATHAN, GERALENE", "OCI2-003", "2026-12-02T23:01:00Z");
  amido.a!.time_out = "2026-12-03T08:00:00Z";
  assert.equal(
    sortAttendanceRows([bathan, amido], "first-arrival")[0].p.student_id,
    "OCI2-002",
  );
  bathan.a!.time_in = "2026-12-02T22:59:00Z";
  assert.equal(
    sortAttendanceRows([amido, bathan], "first-arrival")[0].p.student_id,
    "OCI2-003",
  );
});

test("filtered attendance is sorted before pagination and newly recorded arrivals join their correct position", () => {
  const rows = Array.from({ length: 25 }, (_, i) =>
    row(
      `STUDENT ${String(i).padStart(2, "0")}`,
      `S-${i}`,
      `2026-12-02T23:${String(24 - i).padStart(2, "0")}:00Z`,
    ),
  );
  const filtered = rows.filter((row) => row.p.student_id !== "S-24");
  const ordered = sortAttendanceRows(filtered, "first-arrival");
  assert.deepEqual(
    ordered.slice(0, 10).map((row) => row.p.student_id),
    Array.from({ length: 10 }, (_, i) => `S-${23 - i}`),
  );
  assert.deepEqual(
    ordered.slice(10, 20).map((row) => row.p.student_id),
    Array.from({ length: 10 }, (_, i) => `S-${13 - i}`),
  );
  const newArrival = row("NEW, STUDENT", "S-25", "2026-12-02T23:00:30Z");
  assert.equal(
    sortAttendanceRows([...ordered, newArrival], "first-arrival")[0].p
      .student_id,
    "S-25",
  );
  const historical = filtered.map((row) => ({
    ...row,
    a: {
      ...row.a!,
      school_date: "2025-01-01",
      time_in: row.a!.time_in.replace("2026-12-02", "2024-12-31"),
    },
  }));
  assert.deepEqual(
    sortAttendanceRows(historical, "first-arrival").map(
      (row) => row.p.student_id,
    ),
    ordered.map((row) => row.p.student_id),
  );
});
