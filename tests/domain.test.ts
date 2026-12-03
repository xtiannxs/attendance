import test from "node:test";
import assert from "node:assert/strict";
import {
  attendanceStatus,
  defaults,
  schoolDate,
  schoolMinutes,
  isSchoolDay,
  csv,
  maskedName,
  type Attendance,
} from "../src/lib/domain";
const settings = { ...defaults, configured: true };
const a: Attendance = {
  id: "a",
  student_id: "s",
  school_date: "2026-11-30",
  time_in: "2026-11-29T23:00:00Z",
  time_out: null,
  late: false,
  in_code: "ABCD",
  out_code: null,
};
test("school date respects local midnight and year boundary", () => {
  assert.equal(
    schoolDate(new Date("2026-12-31T17:00Z"), "Asia/Manila"),
    "2027-01-01",
  );
  assert.equal(
    schoolMinutes(new Date("2026-11-29T23:30Z"), "Asia/Manila"),
    450,
  );
});
test("arrival cutoff distinguishes pending from missing attendance", () => {
  assert.equal(
    attendanceStatus(
      undefined,
      "2026-11-30",
      settings,
      new Date("2026-11-30T00:59Z"),
    ),
    "Not yet arrived",
  );
  assert.equal(
    attendanceStatus(
      undefined,
      "2026-11-30",
      settings,
      new Date("2026-11-30T01:00Z"),
    ),
    "No attendance recorded",
  );
  assert.equal(
    attendanceStatus(
      undefined,
      "2026-11-27",
      settings,
      new Date("2026-11-30T00:00Z"),
    ),
    "No attendance recorded",
  );
});
test("weekends and holidays do not become missing attendance", () => {
  assert.equal(
    attendanceStatus(undefined, "2026-11-29", settings),
    "No school",
  );
  assert.equal(
    isSchoolDay("2026-11-30", { ...settings, holidays: ["2026-11-30"] }),
    false,
  );
});
test("record status preserves late flag after departure", () => {
  assert.equal(attendanceStatus(a, a.school_date, settings), "On campus");
  assert.equal(
    attendanceStatus({ ...a, late: true }, a.school_date, settings),
    "Late",
  );
  assert.equal(
    attendanceStatus(
      { ...a, late: true, time_out: "2026-11-30T08:00Z" },
      a.school_date,
      settings,
    ),
    "Completed",
  );
});
test("CSV safely escapes delimiters, quotes, newlines and spreadsheet formulas", () => {
  assert.equal(
    csv([["=CMD()", 'a,"b', "line\nnext", null]]),
    '"\'=CMD()","a,""b","line\nnext",""',
  );
  assert.ok(csv([["  +cmd"]]).startsWith("\"'"));
});
test("public display masks family names", () => {
  assert.equal(maskedName("Sofia Reyes"), "Sofia R.");
  assert.equal(maskedName("  Mateo Dela Cruz  "), "Mateo C.");
  assert.equal(maskedName("Sofia"), "Sofia");
});
