import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import {
  attendanceReportBytes,
  createAttendanceReport,
} from "../src/lib/attendance-report";
import {
  defaults,
  sortAttendanceRows,
  type Profile,
  type Attendance,
} from "../src/lib/domain";

const settings = {
  ...defaults,
  configured: true,
  timezone: "Asia/Manila",
  school_days: [0, 1, 2, 3, 4, 5, 6],
};
const student: Profile = {
  id: "test",
  student_id: "000123",
  name: "TEST, STUDENT WITH A LONG FULL NAME",
  grade: "12",
  section: "OCI 2",
  role: "student",
  active: true,
  must_change_password: false,
};
const attendance: Attendance = {
  id: "entry",
  student_id: "test",
  school_date: "2026-12-01",
  time_in: "2026-11-30T23:05:00Z",
  time_out: "2026-12-01T08:10:00Z",
  late: false,
  in_code: "in",
  out_code: "out",
};

test("Excel preserves the selected attendance order for all filtered rows, beyond the visible page", async () => {
  const rows = Array.from({ length: 15 }, (_, i) => ({
    p: {
      ...student,
      id: `s-${i}`,
      student_id: `ID-${i}`,
      name: `STUDENT ${String(i).padStart(2, "0")}`,
    },
    a: {
      ...attendance,
      student_id: `s-${i}`,
      time_in: `2026-11-30T23:${String(14 - i).padStart(2, "0")}:00Z`,
    },
  })).filter((row) => row.p.id !== "s-13");
  for (const order of ["first-arrival", "az"] as const) {
    const ordered = sortAttendanceRows(rows, order);
    const bytes = await attendanceReportBytes(
      ordered,
      "2026-12-01",
      "2026-12-02",
      settings,
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes);
    const sheet = workbook.getWorksheet("Attendance")!;
    assert.equal(sheet.rowCount, ordered.length + 1);
    assert.deepEqual(
      ordered.map((_, i) => sheet.getCell(`A${i + 2}`).value),
      ordered.map((row) => row.p.student_id),
    );
    assert.equal(
      sheet.getCell("A2").value,
      order === "first-arrival" ? "ID-14" : "ID-0",
    );
  }
});

test("saved Excel report retains fitted columns, identities, dates and school-local times", async () => {
  const bytes = await attendanceReportBytes(
    [{ p: student, a: attendance }],
    "2026-12-01",
    "2026-12-02",
    settings,
  );
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const sheet = workbook.getWorksheet("Attendance")!;
  assert.equal(sheet.getCell("A1").value, "Student ID");
  assert.equal(
    (sheet.getCell("A1").fill as ExcelJS.FillPattern | undefined)?.pattern,
    "none",
  );
  assert.equal(sheet.getCell("A1").font.bold, undefined);
  assert.equal(
    (sheet.getCell("B2").fill as ExcelJS.FillPattern | undefined)?.pattern,
    "none",
  );
  assert.deepEqual(sheet.getCell("B2").border, {});
  assert.equal(sheet.getCell("A2").value, "000123");
  assert.equal(sheet.getCell("B2").value, student.name);
  assert.equal(
    (sheet.getCell("E2").value as Date).toISOString(),
    "2026-12-01T00:00:00.000Z",
  );
  const timeIn = sheet.getCell("F2").value as Date;
  const timeOut = sheet.getCell("G2").value as Date;
  assert.equal(timeIn.getUTCHours(), 7);
  assert.equal(timeIn.getUTCMinutes(), 5);
  assert.equal(timeOut.getUTCHours(), 16);
  assert.equal(timeOut.getUTCMinutes(), 10);
  assert.equal(sheet.getCell("F2").numFmt, "h:mm AM/PM");
  assert.equal(sheet.getCell("H2").value, "Completed");
  assert.equal(sheet.getCell("K2").value, "Asia/Manila");
  assert.ok(sheet.getColumn(2).width! > student.name.length);
  assert.ok(sheet.getColumn(10).width! > "Missing Time Out".length);
  assert.equal(sheet.getCell("B2").alignment.horizontal, "left");
  assert.equal(sheet.getCell("F2").alignment.horizontal, "center");
  assert.equal(sheet.views?.length ?? 0, 0);
  assert.equal(sheet.pageSetup.printTitlesRow, undefined);
});

test("Excel report fits all 1,000 rows and safely stores formula-like text", async () => {
  const rows = Array.from({ length: 1000 }, (_, index) => ({
    p: {
      ...student,
      id: String(index),
      name:
        index === 999 ? '=HYPERLINK("https://example.com")' : "Test Learner",
    },
  }));
  const workbook = createAttendanceReport(
    rows,
    "2026-12-01",
    "2026-12-02",
    settings,
  );
  const bytes = await workbook.xlsx.writeBuffer();
  const reloaded = new ExcelJS.Workbook();
  await reloaded.xlsx.load(bytes);
  const sheet = reloaded.getWorksheet("Attendance")!;
  assert.equal(sheet.rowCount, 1001);
  assert.equal(sheet.getCell("B1001").value, rows[999].p.name);
  assert.equal(sheet.getCell("B1001").type, ExcelJS.ValueType.String);
  assert.ok(sheet.getColumn(2).width! > rows[999].p.name.length);
  assert.equal(sheet.getCell("F2").value, null);
  assert.equal(sheet.getCell("G2").value, null);
  assert.equal(sheet.getCell("J2").value, "");
});

test("empty reports keep useful headers and unusually long names wrap with a taller row", () => {
  const empty = createAttendanceReport(
    [],
    "2026-12-01",
    "2026-12-02",
    settings,
  ).getWorksheet("Attendance")!;
  assert.equal(empty.rowCount, 1);
  assert.equal(empty.getCell("B1").value, "Name");
  const sheet = createAttendanceReport(
    [
      {
        p: { ...student, name: "Long name ".repeat(25) },
        a: { ...attendance, time_out: null },
      },
    ],
    "2026-12-01",
    "2026-12-02",
    settings,
  ).getWorksheet("Attendance")!;
  assert.equal(sheet.getCell("J2").value, "Yes");
  assert.equal(sheet.getColumn(2).width, 80);
  assert.equal(sheet.getCell("B2").alignment.wrapText, true);
  assert.ok(sheet.getRow(2).height! > 22);
});

test("manual student exports use the saved compact ID without widening the ID column", async () => {
  const bytes = await attendanceReportBytes(
    [
      {
        p: { ...student, qr_only: true, student_id: "QR-000001" },
        a: attendance,
      },
    ],
    "2026-12-01",
    "2026-12-02",
    settings,
  );
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const sheet = workbook.getWorksheet("Attendance")!;
  assert.equal(sheet.getCell("A2").value, "QR-000001");
  assert.equal(sheet.getCell("B2").value, student.name);
  assert.equal(sheet.getCell("H2").value, "Completed");
  assert.ok(sheet.getColumn(1).width! < 20);
});
