import assert from "node:assert/strict";
import test from "node:test";
import { formatStudentName, studentNameFields } from "../src/lib/student-name";

test("manual names save surname first with an optional middle initial", () => {
  assert.equal(
    formatStudentName({
      lastName: " Cunanan ",
      firstName: "Christian",
      middleInitial: "",
    }),
    "CUNANAN, CHRISTIAN",
  );
  assert.equal(
    formatStudentName({
      lastName: "aguilar",
      firstName: "Heneessy",
      middleInitial: "n.",
    }),
    "AGUILAR, HENEESSY N.",
  );
  assert.equal(
    formatStudentName({
      lastName: "de la Cruz",
      firstName: "  Juan   Miguel ",
      middleInitial: "ñ",
    }),
    "DE LA CRUZ, JUAN MIGUEL Ñ.",
  );
  assert.equal(
    formatStudentName({
      lastName: "O'Neil-Santos",
      firstName: "Ana María",
      middleInitial: " ",
    }),
    "O'NEIL-SANTOS, ANA MARÍA",
  );
});

test("required name parts and the optional initial are validated", () => {
  const valid = { lastName: "Santos", firstName: "Ana", middleInitial: "" };
  assert.throws(
    () => formatStudentName({ ...valid, lastName: " " }),
    /last name and first name/,
  );
  assert.throws(
    () => formatStudentName({ ...valid, firstName: " " }),
    /last name and first name/,
  );
  for (const middleInitial of ["Anne", "AB", "1", ".", "N.."])
    assert.throws(
      () => formatStudentName({ ...valid, middleInitial }),
      /one letter/,
    );
  assert.throws(
    () => formatStudentName({ ...valid, lastName: "Santos," }),
    /without commas/,
  );
  assert.throws(
    () => formatStudentName({ ...valid, firstName: "A".repeat(100) }),
    /100 characters/,
  );
});

test("editing canonical names preserves compound names and absent initials", () => {
  for (const name of [
    "CUNANAN, CHRISTIAN",
    "AGUILAR, HENEESSY N.",
    "AMIDO, STEPHANIE JHERIELLE L.",
    "DE LA CRUZ, JUAN MIGUEL Ñ.",
  ])
    assert.equal(formatStudentName(studentNameFields(name)), name);
  assert.deepEqual(studentNameFields("Christian Cunanan"), {
    lastName: "",
    firstName: "",
    middleInitial: "",
  });
});
