import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  normalizeStudentInput,
  studentTemporaryPassword,
} from "../src/lib/student-input";
import { createStudent } from "../src/lib/create-student";

test("manual and legacy CSV input use the same canonical name and required details", () => {
  const fields = {
    last_name: " de la Cruz ",
    first_name: "Ana Maria",
    middle_initial: "n.",
    lrn: "000000000123",
    grade: "12",
    section: "OCI 2",
  };
  const expected = {
    name: "DE LA CRUZ, ANA MARIA N.",
    lrn: fields.lrn,
    grade: "12",
    section: "OCI 2",
  };
  assert.deepEqual(normalizeStudentInput(fields), expected);
  assert.deepEqual(normalizeStudentInput(expected), expected);
  assert.equal(studentTemporaryPassword(expected.name), "delacruz123");
  assert.equal(
    normalizeStudentInput({ ...fields, middle_initial: "" }).name,
    "DE LA CRUZ, ANA MARIA",
  );
  for (const changed of [
    { lrn: "123" },
    { first_name: "" },
    { grade: "" },
    { section: "" },
    { middle_initial: "AB" },
  ])
    assert.throws(() => normalizeStudentInput({ ...fields, ...changed }));
  assert.throws(() =>
    normalizeStudentInput({ ...expected, name: "Ana Maria Cruz" }),
  );
});

test("interrupted finalization resumes without creating another Auth account", async () => {
  let account: string | null = null,
    creates = 0,
    finishes = 0;
  const id = randomUUID();
  const db = {
    rpc: async (name: string) => {
      if (name === "reserve_student_creation")
        return { data: { id }, error: null };
      if (name === "student_creation_auth_user")
        return { data: account, error: null };
      finishes++;
      return finishes === 1
        ? { data: null, error: { message: "Connection interrupted" } }
        : {
            data: {
              id,
              student_id: "QR-000001",
              name: "TEST, LEARNER",
              must_change_password: true,
            },
            error: null,
          };
    },
    auth: {
      admin: {
        createUser: async () => {
          creates++;
          account = randomUUID();
          return { error: null };
        },
      },
    },
  } as unknown as SupabaseClient;
  const row = {
    name: "TEST, LEARNER",
    lrn: "000000000123",
    grade: "12",
    section: "OCI 2",
    request_id: randomUUID(),
  };
  await assert.rejects(createStudent(db, randomUUID(), row), /interrupted/);
  const result = await createStudent(db, randomUUID(), row);
  assert.equal(creates, 1);
  assert.equal(result.credentials?.temporary_password, "test123");
});

test("student creation migration is atomic, resumable, role restricted and preserves existing students", async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key,email text)",
    );
    for (const file of (await readdir("supabase/migrations"))
      .filter((file) => file.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const admin = randomUUID(),
      gate = randomUUID();
    for (const [id, role] of [
      [admin, "admin"],
      [gate, "gate"],
    ]) {
      await db.query("insert into auth.users(id) values($1)", [id]);
      await db.query(
        "insert into profiles(id,role,name,must_change_password) values($1,$2,'Test Account',false)",
        [id, role],
      );
    }
    type Job = { id: string; student_id: string };
    const reserve = async (
      actor = admin,
      lrn = "000000000123",
      request = randomUUID(),
      studentId: string | null = null,
    ) =>
      (
        await db.query<{ job: Job }>(
          "select reserve_student_creation($1,$2,'TEST, LEARNER N.',$3,'12','OCI 2',$4) as job",
          [actor, request, lrn, studentId],
        )
      ).rows[0].job;
    const finish = async (job: Job, auth: string) =>
      (
        await db.query<{
          student: {
            id: string;
            student_id: string;
            qr_only: boolean;
            must_change_password: boolean;
          };
        }>("select finish_student_creation($1,$2,$3) as student", [
          admin,
          job.id,
          auth,
        ])
      ).rows[0].student;
    await assert.rejects(reserve(gate), /Administrator access/);
    await assert.rejects(reserve(admin, "123"), /Invalid student details/);
    const request = randomUUID(),
      job = await reserve(admin, "000000000123", request);
    assert.equal(job.student_id, "QR-000001");
    assert.equal((await reserve(admin, "000000000123")).id, job.id);
    await assert.rejects(finish(job, randomUUID()), /could not be verified/);
    assert.equal(
      (await db.query("select * from profiles where id=$1", [job.id])).rows
        .length,
      0,
    );
    const auth = randomUUID();
    await db.query("insert into auth.users(id,email) values($1,$2)", [
      auth,
      `student-${job.id}@attendance.invalid`,
    ]);
    const student = await finish(job, auth);
    assert.equal(student.id, job.id);
    assert.equal(student.qr_only, false);
    assert.equal(student.must_change_password, true);
    assert.deepEqual(await finish(job, auth), student);
    assert.equal((await reserve(admin, "000000000123", request)).id, job.id);
    assert.equal(
      (
        await db.query(
          "select * from student_qr_credentials where student_id=$1",
          [job.id],
        )
      ).rows.length,
      1,
    );
    await assert.rejects(reserve(), /already in the directory/);
    const second = await reserve(admin, "000000000124");
    const secondAuth = randomUUID();
    await db.query("insert into auth.users(id,email) values($1,$2)", [
      secondAuth,
      `student-${second.id}@attendance.invalid`,
    ]);
    await finish(second, secondAuth);
    const lookup = async (name: string) =>
      (
        await db.query<{ email: string | null }>(
          "select student_sign_in_email($1) as email",
          [name],
        )
      ).rows[0].email;
    assert.equal(await lookup("test learner"), null);
    assert.equal(
      await lookup(job.student_id.toLowerCase()),
      `student-${job.id}@attendance.invalid`,
    );
    assert.equal(
      await lookup(second.student_id.toLowerCase()),
      `student-${second.id}@attendance.invalid`,
    );
    const original = await db.query("select * from profiles where id=$1", [
      student.id,
    ]);
    await reserve(admin, "000000000125", randomUUID(), "QR-000003");
    const automatic = await reserve(admin, "000000000126");
    assert.equal(automatic.student_id, "QR-000004");
    assert.deepEqual(
      await db.query("select * from profiles where id=$1", [student.id]),
      original,
    );
    await db.exec("set role anon");
    await assert.rejects(reserve(), /permission denied/);
    await assert.rejects(
      db.query("select * from student_creation_jobs"),
      /permission denied/,
    );
    await db.exec("reset role");
  } finally {
    await db.close();
  }
});
