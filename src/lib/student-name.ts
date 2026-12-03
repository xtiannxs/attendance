export type StudentNameFields = {
  lastName: string;
  firstName: string;
  middleInitial: string;
};

const initialPattern = /^\p{L}\p{M}*\.?$/u;
const clean = (value: string) => value.trim().replace(/\s+/gu, " ");

export function formatStudentName(fields: StudentNameFields) {
  const last = clean(fields.lastName);
  const first = clean(fields.firstName);
  const initial = clean(fields.middleInitial);
  if (!last || !first)
    throw new Error("Enter the student's last name and first name.");
  if (last.includes(",") || first.includes(","))
    throw new Error(
      "Enter names without commas. The comma is added automatically.",
    );
  if (initial && !initialPattern.test(initial))
    throw new Error(
      "Enter one letter for the middle initial, or leave it blank.",
    );
  const name =
    `${last}, ${first}${initial ? ` ${initial.replace(/\.$/, "")}.` : ""}`.toUpperCase();
  if (name.length > 100)
    throw new Error("The complete name must be 100 characters or fewer.");
  return name;
}

export function studentNameFields(name = ""): StudentNameFields {
  const comma = name.indexOf(",");
  // Do not guess the surname of an older free-form or compound name.
  if (comma < 0) return { lastName: "", firstName: "", middleInitial: "" };
  const lastName = clean(name.slice(0, comma));
  const given = clean(name.slice(comma + 1));
  const parts = given.split(" ");
  const last = parts.at(-1) ?? "";
  const hasInitial =
    parts.length > 1 && last.endsWith(".") && initialPattern.test(last);
  return {
    lastName,
    firstName: hasInitial ? parts.slice(0, -1).join(" ") : given,
    middleInitial: hasInitial ? last.replace(/\.$/, "") : "",
  };
}
