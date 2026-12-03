import { formatStudentName, studentNameFields } from "./student-name";

export const studentCsvColumns = [
  "Last_Name",
  "First_Name",
  "Middle_Initial",
  "LRN",
  "Grade",
  "Section",
];
export function normalizeStudentInput(row: Record<string, unknown>) {
  const read = (key: string) => String(row[key] ?? "").trim();
  const fields =
    read("last_name") || read("first_name")
      ? {
          lastName: read("last_name"),
          firstName: read("first_name"),
          middleInitial: read("middle_initial"),
        }
      : studentNameFields(read("name"));
  const name = formatStudentName(fields);
  const lrn = read("lrn");
  if (!/^\d{12}$/.test(lrn))
    throw new Error("Enter a 12-digit LRN, including leading zeros.");
  const grade = read("grade"),
    section = read("section"),
    student_id = read("student_id");
  if (!grade || grade.length > 30 || !section || section.length > 40)
    throw new Error(
      "Enter a grade (up to 30 characters) and section (up to 40 characters).",
    );
  if (student_id && !/^[A-Za-z0-9_-]{1,40}$/.test(student_id))
    throw new Error("Invalid Student ID.");
  return { name, lrn, grade, section, ...(student_id ? { student_id } : {}) };
}
export function studentTemporaryPassword(name: string) {
  const { lastName } = studentNameFields(name);
  if (!lastName)
    throw new Error("Enter the student's last name and first name separately.");
  return lastName.toLowerCase().replace(/\s+/gu, "") + "123";
}
