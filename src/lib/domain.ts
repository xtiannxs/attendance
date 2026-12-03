export type Role = "student" | "staff" | "admin" | "gate";
export type Profile = {
  id: string;
  student_id: string | null;
  name: string;
  grade: string;
  section: string;
  role: Role;
  active: boolean;
  must_change_password: boolean;
  lrn?: string | null;
  sex?: "F" | "M";
  gate_locked?: boolean;
  qr_only?: boolean;
  created_at?: string;
};
export type Attendance = {
  id: string;
  student_id: string;
  school_date: string;
  time_in: string;
  time_out: string | null;
  late: boolean;
  in_code: string;
  out_code: string | null;
};
export type Settings = {
  school_name: string;
  timezone: string;
  start_time: string;
  late_minutes: number;
  arrival_cutoff: string;
  school_days: number[];
  holidays: string[];
  configured: boolean;
};
export const gateCooldownMs = 60_000;
export type GateScanResult = {
  masked_name: string;
  lrn_display?: string | null;
  status: "in" | "out" | "already_in" | "complete";
  recorded_at: string;
};
export type StudentQr = { code: string | null };
export type ManualStudent = {
  name: string;
  lrn: string;
  grade: string;
  section: string;
};
export const lrnPattern = /^[0-9]{12}$/;
export type AttendanceOrder = "first-arrival" | "az";

export function sortAttendanceRows<T extends { p: Profile; a?: Attendance }>(
  rows: T[],
  order: AttendanceOrder,
) {
  const arrival = (row: T) => {
    const time = row.a ? Date.parse(row.a.time_in) : NaN;
    return Number.isFinite(time) ? time : Infinity;
  };
  return [...rows].sort((left, right) => {
    if (order === "first-arrival") {
      const first = arrival(left),
        second = arrival(right);
      if (first !== second) return first < second ? -1 : 1;
    }
    return (
      left.p.name.localeCompare(right.p.name, "en", {
        sensitivity: "base",
        numeric: true,
      }) ||
      (left.p.student_id ?? "").localeCompare(right.p.student_id ?? "", "en", {
        numeric: true,
      }) ||
      left.p.id.localeCompare(right.p.id)
    );
  });
}

export function sortStudents(students: Profile[], order: "newest" | "az") {
  return [...students].sort((a, b) => {
    if (order === "newest") {
      const difference =
        Date.parse(b.created_at ?? "1970-01-01") -
        Date.parse(a.created_at ?? "1970-01-01");
      if (difference) return difference;
    }
    return (
      a.name.localeCompare(b.name, "en", {
        sensitivity: "base",
        numeric: true,
      }) || a.id.localeCompare(b.id)
    );
  });
}
export type Audit = {
  id: string;
  actor_id: string;
  actor_name?: string | null;
  student_id: string;
  reason: string;
  before_record: unknown;
  after_record: unknown;
  created_at: string;
};
export type Snapshot = {
  profile: Profile;
  students: Profile[];
  attendance: Attendance[];
  settings: Settings;
  audit: Audit[];
};
export const schoolName = "Olinsterg College Inc.";
export const appName = "Olinsterg Attendance";
export const defaults: Settings = {
  school_name: schoolName,
  timezone: "Asia/Manila",
  start_time: "08:00",
  late_minutes: 15,
  arrival_cutoff: "09:00",
  school_days: [1, 2, 3, 4, 5],
  holidays: [],
  configured: false,
};
export function schoolDate(now: Date, timezone: string) {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return `${p.find((x) => x.type === "year")!.value}-${p.find((x) => x.type === "month")!.value}-${p.find((x) => x.type === "day")!.value}`;
}
export function schoolMinutes(now: Date, timezone: string) {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  return (
    Number(p.find((x) => x.type === "hour")!.value) * 60 +
    Number(p.find((x) => x.type === "minute")!.value)
  );
}
export function minutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}
export function isSchoolDay(date: string, s: Settings) {
  return (
    s.school_days.includes(new Date(`${date}T12:00:00Z`).getUTCDay()) &&
    !s.holidays.includes(date)
  );
}
export function attendanceStatus(
  a: Attendance | undefined,
  date: string,
  s: Settings,
  now = new Date(),
) {
  if (a) return a.time_out ? "Completed" : a.late ? "Late" : "On campus";
  if (!isSchoolDay(date, s)) return "No school";
  const today = schoolDate(now, s.timezone);
  return date < today ||
    (date === today &&
      schoolMinutes(now, s.timezone) >= minutes(s.arrival_cutoff))
    ? "No attendance recorded"
    : "Not yet arrived";
}
export function formatTime(value: string | null | undefined, timezone: string) {
  return value
    ? new Intl.DateTimeFormat("en", {
        timeZone: timezone,
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(new Date(value))
    : "—";
}
export function maskedName(name: string) {
  const parts = name.trim().split(/\s+/);
  return `${parts[0]} ${parts.length > 1 ? parts.at(-1)![0] + "." : ""}`.trim();
}
export function csvCell(value: unknown) {
  let s = String(value ?? "");
  if (/^[\s]*[=+@-]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function csv(rows: unknown[][]) {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}
