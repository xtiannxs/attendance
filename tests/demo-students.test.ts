import assert from "node:assert/strict";
import test from "node:test";
import {
  demoRecord,
  demoProfiles,
  demoState,
  demoStudentQr,
  saveDemo,
  saveDemoStudent,
  demoSnapshot,
} from "../src/lib/demo";
import { sortStudents } from "../src/lib/domain";

test("school roster replaces old samples once and preserves subsequent student edits", () => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  const state = demoState();
  assert.equal(state.students.length, 18);
  assert.equal(new Set(state.students.map((student) => student.lrn)).size, 18);
  assert.ok(
    state.students.every(
      (student) => student.grade === "12" && student.section === "OCI 2",
    ),
  );
  assert.equal(state.attendance.length, 0);
  assert.equal(Object.keys(state.credentials).length, 18);
  assert.equal(new Set(Object.values(state.credentials)).size, 18);
  assert.ok(
    state.students.every((student) => /^\d{12}$/.test(student.lrn ?? "")),
  );
  // Simulate a saved roster from before the requested replacement.
  const legacy = {
    ...state,
    rosterVersion: undefined,
    students: [{ ...state.students[0], id: "s-1", name: "Old sample" }],
    credentials: { "s-1": "old-qr" },
    scans: { "old-request": { status: "in" } },
    audit: [{ id: "old-audit" }],
    attendance: [{ student_id: "s-1" }],
  };
  values.set("gatewise-demo-v1", JSON.stringify(legacy));
  const migrated = demoState();
  assert.equal(migrated.students.length, 18);
  assert.equal(
    migrated.students.some((student) => student.id === "s-1"),
    false,
  );
  assert.deepEqual(migrated.attendance, []);
  assert.deepEqual(migrated.audit, []);
  assert.deepEqual(migrated.scans, {});
  assert.equal(migrated.credentials["s-1"], undefined);
  assert.deepEqual(migrated.settings, state.settings);
  assert.throws(() => demoRecord("old-qr", "old-request"), /invalid/);
  state.settings.school_days = [0, 1, 2, 3, 4, 5, 6];
  saveDemo(state);

  const input = {
    name: "Test Learner",
    lrn: "000000987654",
    grade: "10",
    section: "Emerald",
  };
  const student = saveDemoStudent(input);
  assert.equal(student.student_id, "QR-000001");
  assert.throws(
    () => saveDemoStudent({ ...input, grade: " " }),
    /grade and section/,
  );
  assert.throws(
    () => saveDemoStudent({ ...input, section: "" }),
    /grade and section/,
  );
  assert.equal(sortStudents(demoState().students, "newest")[0].id, student.id);
  assert.throws(() => saveDemoStudent(input), /already exists/);
  const { code } = demoStudentQr(student.id);
  assert.ok(code);
  assert.ok(!code.includes(student.lrn!));
  const requestId = crypto.randomUUID();
  const result = demoRecord(code, requestId);
  assert.deepEqual(demoRecord(code, requestId), result);
  const otherCode = demoStudentQr(demoProfiles.student.id).code!;
  assert.throws(
    () => demoRecord(otherCode, requestId),
    /request does not match/,
  );
  assert.equal(result.status, "in");
  assert.equal(result.lrn_display, input.lrn);
  assert.equal(demoRecord(code, crypto.randomUUID()).status, "already_in");
  const originalCreated = student.created_at;
  saveDemoStudent({ ...input, name: "Aaron Learner" }, student.id);
  const edited = demoState().students.find((entry) => entry.id === student.id)!;
  assert.equal(edited.name, "Aaron Learner");
  assert.equal(edited.created_at, originalCreated);
  assert.equal(demoStudentQr(student.id).code, code);
  assert.equal(sortStudents(demoState().students, "az")[0].id, student.id);
  assert.equal(demoSnapshot("student").profile.id, "oci2-001");
  assert.equal(demoState().students.length, 19);
  assert.equal(demoSnapshot("student").attendance.length, 0);
  const saved = demoState();
  saved.students.find((entry) => entry.id === student.id)!.student_id =
    `QR-${student.id}`;
  saveDemo(saved);
  const upgraded = demoState();
  assert.equal(
    upgraded.students.find((entry) => entry.id === student.id)!.student_id,
    "QR-000001",
  );
  assert.equal(demoStudentQr(student.id).code, code);
  assert.equal(
    upgraded.attendance.find((entry) => entry.student_id === student.id)
      ?.time_in,
    result.recorded_at,
  );
  const second = saveDemoStudent({
    ...input,
    name: "Second Learner",
    lrn: "000000987655",
  });
  assert.equal(second.student_id, "QR-000002");
});
