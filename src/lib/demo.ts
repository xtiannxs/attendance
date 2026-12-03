import {
  defaults,
  schoolDate,
  schoolMinutes,
  minutes,
  isSchoolDay,
  maskedName,
  type Snapshot,
  type Profile,
  type Role,
  type Attendance,
  gateCooldownMs,
  lrnPattern,
  type ManualStudent,
  type GateScanResult,
} from "./domain";
const KEY = "gatewise-demo-v1";
import { rosterVersion, schoolRoster } from "./school-roster";
export const demoProfiles: Record<Role, Profile> = {
  admin: {
    id: "admin",
    name: "Alex Morgan",
    role: "admin",
    student_id: null,
    grade: "",
    section: "",
    active: true,
    must_change_password: false,
  },
  staff: {
    id: "staff",
    name: "Jamie Cruz",
    role: "staff",
    student_id: null,
    grade: "",
    section: "",
    active: true,
    must_change_password: false,
  },
  gate: {
    id: "gate",
    name: "Main Gate",
    role: "gate",
    student_id: null,
    grade: "",
    section: "",
    active: true,
    must_change_password: false,
  },
  student: schoolRoster()[0],
};
type DemoState = Omit<Snapshot, "profile"> & {
  rosterVersion: string;
  credentials: Record<string, string>;
  scans: Record<string, GateScanResult>;
  scanCredentials?: Record<string, string>;
};
function nextManualStudentId(students: Profile[]) {
  const used = new Set(students.map((student) => student.student_id));
  let number = 1;
  while (used.has(`QR-${String(number).padStart(6, "0")}`)) number++;
  return `QR-${String(number).padStart(6, "0")}`;
}
export function demoState(): DemoState {
  const saved = localStorage.getItem(KEY);
  const previous = saved ? (JSON.parse(saved) as DemoState) : null;
  if (previous?.rosterVersion === rosterVersion) {
    let changed = false;
    for (const student of previous.students) {
      if (
        student.qr_only &&
        /^QR-[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(student.student_id ?? "")
      ) {
        student.student_id = nextManualStudentId(previous.students);
        changed = true;
      }
    }
    if (changed) saveDemo(previous);
    return previous;
  }

  const students = schoolRoster();
  const settings = previous?.settings ?? { ...defaults, configured: true };
  if (settings.school_name === "Greenfield Academy")
    settings.school_name = defaults.school_name;
  const state: DemoState = {
    rosterVersion,
    students,
    settings,
    // Old attendance and QR credentials belong to the replaced roster.
    attendance: [],
    audit: [],
    credentials: Object.fromEntries(
      students.map((student) => [student.id, newDemoQr()]),
    ),
    scans: {},
  };
  saveDemo(state);
  return state;
}
export function saveDemo(state: DemoState) {
  localStorage.setItem(KEY, JSON.stringify(state));
}
export function demoSnapshot(role: Role): Snapshot {
  const s = demoState();
  const student = s.students.find(
    (profile) => profile.id === demoProfiles.student.id,
  )!;
  return {
    profile: role === "student" ? student : demoProfiles[role],
    settings: s.settings,
    students: role === "student" ? [student] : s.students,
    attendance:
      role === "student"
        ? s.attendance.filter((a) => a.student_id === demoProfiles.student.id)
        : s.attendance,
    audit:
      role === "student"
        ? []
        : s.audit.map((entry) => ({
            ...entry,
            actor_name:
              entry.actor_name ??
              Object.values(demoProfiles).find(
                (profile) => profile.id === entry.actor_id,
              )?.name,
          })),
  };
}
const newDemoQr = () => `gatewise-demo.${crypto.randomUUID()}`;

export function saveDemoStudent(
  input: ManualStudent & { student_id?: string },
  studentId?: string,
) {
  const state = demoState();
  const existing = studentId
    ? state.students.find((student) => student.id === studentId)
    : undefined;
  if (!input.name.trim()) throw new Error("Enter the student's full name.");
  if (!input.grade.trim() || !input.section.trim())
    throw new Error("Enter the student's grade and section.");
  if (input.lrn ? !lrnPattern.test(input.lrn) : !existing || existing.qr_only)
    throw new Error("Enter a 12-digit LRN.");
  if (
    state.students.some(
      (student) =>
        input.lrn && student.lrn === input.lrn && student.id !== studentId,
    )
  )
    throw new Error("A student with this LRN already exists.");
  if (studentId) {
    if (!existing) throw new Error("Student not found.");
    existing.lrn = input.lrn;
    existing.name = input.name.trim();
    existing.grade = input.grade.trim();
    existing.section = input.section.trim();
    saveDemo(state);
    return existing;
  }
  const id = crypto.randomUUID();
  const student: Profile = {
    ...input,
    id,
    student_id: input.student_id || nextManualStudentId(state.students),
    role: "student",
    qr_only: true,
    active: true,
    must_change_password: false,
    created_at: new Date().toISOString(),
  };
  state.students.push(student);
  state.credentials[id] = newDemoQr();
  saveDemo(state);
  return student;
}

export function demoStudentQr(studentId: string, issue?: "issue" | "replace") {
  const state = demoState();
  const student = state.students.find((p) => p.id === studentId && p.active);
  if (!student) throw new Error("Student account unavailable.");
  if (
    issue === "replace" ||
    (issue === "issue" && !state.credentials[studentId])
  ) {
    state.credentials[studentId] = newDemoQr();
    saveDemo(state);
  }
  return { code: state.credentials[studentId] ?? null };
}

export function demoRecord(qr: string, requestId: string): GateScanResult {
  const s = demoState(),
    now = new Date(),
    day = schoolDate(now, s.settings.timezone);
  const student = s.students.find(
    (p) => p.active && s.credentials[p.id] === qr,
  );
  if (!student) throw new Error("QR code is invalid or has been replaced.");
  if (Object.hasOwn(s.scans, requestId) && s.scanCredentials?.[requestId]) {
    if (s.scanCredentials[requestId] !== qr)
      throw new Error("Scan request does not match.");
    return { ...s.scans[requestId], lrn_display: student.lrn ?? null };
  }
  const record = s.attendance.find(
    (a) => a.student_id === student.id && a.school_date === day,
  );
  if (!isSchoolDay(day, s.settings))
    throw new Error(
      "No school attendance scheduled today. Adjust the demo calendar in Settings.",
    );
  const code = crypto.randomUUID().slice(0, 8).toUpperCase();
  let status: GateScanResult["status"];
  let recordedAt = now.toISOString();
  if (!record) {
    s.attendance.push({
      id: crypto.randomUUID(),
      student_id: student.id,
      school_date: day,
      time_in: now.toISOString(),
      time_out: null,
      late:
        schoolMinutes(now, s.settings.timezone) >
        minutes(s.settings.start_time) + s.settings.late_minutes,
      in_code: code,
      out_code: null,
    });
    status = "in";
  } else if (record.time_out) {
    status = "complete";
    recordedAt = record.time_out;
  } else if (now.getTime() - Date.parse(record.time_in) < gateCooldownMs) {
    status = "already_in";
    recordedAt = record.time_in;
  } else {
    record.time_out = now.toISOString();
    record.out_code = code;
    status = "out";
  }
  const result = {
    masked_name: maskedName(student.name),
    lrn_display: student.lrn ?? null,
    status,
    recorded_at: recordedAt,
  };
  s.scans = { ...s.scans, [requestId]: result };
  s.scanCredentials = { ...s.scanCredentials, [requestId]: qr };
  saveDemo(s);
  return result;
}
