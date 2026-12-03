import ExcelJS from "exceljs";
import {
  attendanceStatus,
  type Attendance,
  type Profile,
  type Settings,
} from "./domain";

export type ReportRow = { p: Profile; a?: Attendance };

function localTime(value: string | null | undefined, timezone: string) {
  if (!value) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return (part("hour") * 3600 + part("minute") * 60 + part("second")) / 86400;
}

export function createAttendanceReport(
  rows: ReportRow[],
  selected: string,
  today: string,
  settings: Settings,
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.school_name;
  const sheet = workbook.addWorksheet("Attendance");
  const headers = [
    "Student ID",
    "Name",
    "Grade",
    "Section",
    "Date",
    "Time In",
    "Time Out",
    "Status",
    "Late",
    "Missing Time Out",
    "Timezone",
  ];
  sheet.getRow(1).values = headers;
  const date = new Date(`${selected}T00:00:00.000Z`);
  for (const { p, a } of rows) {
    const row = sheet.addRow([
      p.student_id ?? "",
      p.name,
      p.grade,
      p.section,
      date,
      localTime(a?.time_in, settings.timezone),
      localTime(a?.time_out, settings.timezone),
      attendanceStatus(a, selected, settings),
      a?.late ? "Yes" : "No",
      a && !a.time_out && selected < today ? "Yes" : "",
      settings.timezone,
    ]);
    row.getCell(1).numFmt = "@";
    row.getCell(5).numFmt = "m/d/yyyy";
    row.getCell(6).numFmt = row.getCell(7).numFmt = "h:mm AM/PM";
  }

  // Size every column from its header and all exported rows, including rows
  // beyond the current UI page. Extra room accommodates proportional fonts.
  sheet.columns.forEach((_, index) => {
    const column = sheet.getColumn(index + 1);
    let width = headers[index].length + 4;
    column.eachCell({ includeEmpty: true }, (cell) => {
      const text =
        index === 4
          ? "12/31/2026"
          : index === 5 || index === 6
            ? "12:59 PM"
            : cell.text;
      width = Math.max(
        width,
        ...text
          .split(/\r?\n/)
          .map((line) => Array.from(line).length * 1.15 + 4),
      );
    });
    column.width = Math.min(80, Math.max(index === 1 ? 24 : 12, width));
  });
  sheet.eachRow((row) => {
    let lines = 1;
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      const centered = [3, 5, 6, 7, 9, 10].includes(column);
      cell.font = { name: "Calibri", size: 11 };
      cell.alignment = {
        vertical: "middle",
        horizontal: centered ? "center" : "left",
        wrapText: true,
      };
      if (column !== 5 && column !== 6 && column !== 7) {
        const capacity = Math.max(
          1,
          ((sheet.getColumn(column).width ?? 12) - 4) / 1.15,
        );
        lines = Math.max(
          lines,
          cell.text
            .split(/\r?\n/)
            .reduce(
              (sum, line) =>
                sum +
                Math.max(1, Math.ceil(Array.from(line).length / capacity)),
              0,
            ),
        );
      }
    });
    if (lines > 1) row.height = lines * 15 + 3;
  });
  return workbook;
}

export async function attendanceReportBytes(
  rows: ReportRow[],
  selected: string,
  today: string,
  settings: Settings,
) {
  const bytes = await createAttendanceReport(
    rows,
    selected,
    today,
    settings,
  ).xlsx.writeBuffer();
  return new Uint8Array(bytes).buffer;
}
