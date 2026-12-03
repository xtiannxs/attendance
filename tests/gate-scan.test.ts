import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import type { GateScanResult } from "../src/lib/domain";

test("personal QR migration and automatic gate scans", async (t) => {
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key)",
    );
    await db.exec(
      await readFile("supabase/migrations/001_attendance.sql", "utf8"),
    );
    const admin = randomUUID(),
      gate = randomUUID(),
      student = randomUUID();
    for (const [id, role, name] of [
      [admin, "admin", "School Admin"],
      [gate, "gate", "Main Gate"],
      [student, "student", "Sofia Reyes"],
    ]) {
      await db.query("insert into auth.users values ($1)", [id]);
      await db.query(
        "insert into profiles(id, role, name, student_id, must_change_password) values($1,$2,$3,$4,$5)",
        [
          id,
          role,
          name,
          role === "student" ? "2026-001" : null,
          role === "student",
        ],
      );
    }
    await db.exec(
      "update school_settings set configured=true,school_days='{0,1,2,3,4,5,6}'",
    );
    const oldAttendance = (
      await db.query<{ id: string }>(
        `insert into attendance(student_id,school_date,time_in,late,in_code)
      values($1,(now() at time zone 'Asia/Manila')::date-1,now()-interval '1 day',false,'OLD') returning id`,
        [student],
      )
    ).rows[0].id;
    await db.exec(
      await readFile("supabase/migrations/002_student_qr.sql", "utf8"),
    );
    assert.equal(
      (await db.query<{ id: string }>("select id from attendance")).rows[0].id,
      oldAttendance,
    );
    const issue = async (actor: string, replace = false) =>
      (
        await db.query<{ id: string }>(
          "select issue_student_qr($1,$2,$3) as id",
          [actor, student, replace],
        )
      ).rows[0].id;
    const scan = async (
      credential: string,
      request = randomUUID(),
      actor = gate,
    ) =>
      (
        await db.query<{ result: GateScanResult }>(
          "select scan_student_qr($1,$2,$3) as result",
          [actor, credential, request],
        )
      ).rows[0].result;
    let credential = await issue(admin);

    await t.test(
      "admin issues a stable code for a student with a pending password",
      async () => {
        assert.equal(await issue(admin), credential);
        await assert.rejects(issue(student), /Administrator access/);
        await assert.rejects(
          scan(credential, randomUUID(), admin),
          /Gate account required/,
        );
      },
    );
    await t.test(
      "first scan is Time In, including a burst of immediate repeat requests",
      async () => {
        const firstId = randomUUID();
        const first = await scan(credential, firstId);
        assert.equal(first.status, "in");
        assert.equal(first.masked_name, "Sofia R.");
        const repeats = await Promise.all(
          Array.from({ length: 20 }, () => scan(credential)),
        );
        assert.ok(
          repeats.every(
            (r) =>
              r.status === "already_in" && r.recorded_at === first.recorded_at,
          ),
        );
        assert.deepEqual(await scan(credential, firstId), first);
        await db.query(
          `update attendance set time_in=now()-interval '61 seconds'
        where student_id=$1 and id<>$2`,
          [student, oldAttendance],
        );
        assert.deepEqual(
          await scan(credential, firstId),
          first,
          "lost arrival response remains an arrival after cooldown",
        );
      },
    );
    await t.test(
      "a distinct scan after the cooldown records Time Out once",
      async () => {
        const requestId = randomUUID();
        const departure = await scan(credential, requestId);
        assert.equal(departure.status, "out");
        assert.deepEqual(await scan(credential, requestId), departure);
        const after = await scan(credential);
        assert.equal(after.status, "complete");
        assert.equal(after.recorded_at, departure.recorded_at);
      },
    );
    await t.test("new school day starts with Time In", async () => {
      await db.exec("update attendance set school_date=school_date-10");
      assert.equal((await scan(credential)).status, "in");
    });
    await t.test(
      "replacement invalidates the original QR, and deactivation blocks the new one",
      async () => {
        const old = credential;
        credential = await issue(admin, true);
        assert.notEqual(credential, old);
        await assert.rejects(scan(old), /invalid or has been replaced/);
        assert.equal((await scan(credential)).status, "already_in");
        await db.query("update profiles set active=false where id=$1", [
          student,
        ]);
        await assert.rejects(scan(credential), /Student account unavailable/);
      },
    );
    await t.test(
      "browser database roles cannot look up credentials or record scans",
      async () => {
        await db.exec("set role authenticated");
        try {
          await assert.rejects(
            db.query("select * from student_qr_credentials"),
            /permission denied/,
          );
          await assert.rejects(
            db.query("select * from gate_scan_receipts"),
            /permission denied/,
          );
          await assert.rejects(scan(credential), /permission denied/);
        } finally {
          await db.exec("reset role");
        }
      },
    );
    await t.test(
      "existing accounts retain sign-in, and manual students get a scannable QR without an account",
      async () => {
        await db.exec(
          await readFile("supabase/migrations/004_student_lrn.sql", "utf8"),
        );
        const linked = (
          await db.query<{ auth_user_id: string }>(
            "select auth_user_id from profiles where id=$1",
            [admin],
          )
        ).rows[0];
        assert.equal(linked.auth_user_id, admin);
        const add = async (actor: string, lrn: string) =>
          (
            await db.query<{
              result: {
                student: {
                  id: string;
                  student_id: string;
                  lrn: string;
                  qr_only: boolean;
                };
                credential_id: string;
              };
            }>(
              "select add_qr_student($1,'Test Manual',$2,'12','OCI 2') as result",
              [actor, lrn],
            )
          ).rows[0].result;
        await assert.rejects(add(gate, "000000123456"), /Administrator access/);
        await assert.rejects(add(admin, "123"), /12-digit LRN/);
        const added = await add(admin, "000000123456");
        assert.equal(added.student.lrn, "000000123456");
        assert.equal(added.student.qr_only, true);
        assert.equal(
          (
            await db.query("select id from auth.users where id=$1", [
              added.student.id,
            ])
          ).rows.length,
          0,
        );
        await assert.rejects(add(admin, "000000123456"), /duplicate key/);
        const requestId = randomUUID();
        const response = await scan(added.credential_id, requestId);
        assert.equal(response.status, "in");
        assert.equal(response.lrn_display, "••••••••3456");
        assert.deepEqual(await scan(added.credential_id, requestId), response);
        await db.query("update profiles set lrn=$1 where id=$2", [
          "000000123457",
          added.student.id,
        ]);
        assert.equal(
          (await scan(added.credential_id)).lrn_display,
          "••••••••3457",
        );
        const reserved = await add(admin, "000000123458");
        await db.query(
          "update profiles set student_id='QR-000002' where id=$1",
          [reserved.student.id],
        );
        const priorAttendance = (
          await db.query("select * from attendance where student_id=$1", [
            added.student.id,
          ])
        ).rows;
        await db.exec(
          await readFile("supabase/migrations/005_student_order.sql", "utf8"),
        );
        await db.exec(
          await readFile(
            "supabase/migrations/006_manual_student_ids.sql",
            "utf8",
          ),
        );
        const migrated = (
          await db.query<{ student_id: string }>(
            "select student_id from profiles where id=$1",
            [added.student.id],
          )
        ).rows[0];
        assert.equal(migrated.student_id, "QR-000001");
        assert.deepEqual(
          (
            await db.query("select * from attendance where student_id=$1", [
              added.student.id,
            ])
          ).rows,
          priorAttendance,
        );
        assert.equal((await scan(added.credential_id)).status, "already_in");
        const fresh = await add(admin, "000000123459");
        assert.equal(fresh.student.student_id, "QR-000003");
        await assert.rejects(add(admin, "000000123459"), /duplicate key/);
        assert.equal((await scan(fresh.credential_id)).status, "in");
        await db.exec("alter table auth.users add column email text");
        await db.exec(
          await readFile("supabase/migrations/007_student_sign_in.sql", "utf8"),
        );
        const linkedUser = randomUUID();
        await db.query("insert into auth.users (id,email) values ($1,$2)", [
          linkedUser,
          "student@example.test",
        ]);
        await db.query(
          "update profiles set auth_user_id=$1, qr_only=false, name='DE LA CRUZ, ANA MARIA N.' where id=$2",
          [linkedUser, fresh.student.id],
        );
        const lookup = (name: string) =>
          db.query<{ email: string | null }>(
            "select student_sign_in_email($1) as email",
            [name],
          );
        assert.equal(
          (await lookup("de la cruz ana maria")).rows[0].email,
          "student@example.test",
        );
        assert.equal(
          (await lookup("de la cruz ana maria n")).rows[0].email,
          null,
        );
        const duplicate = randomUUID();
        await db.query("insert into auth.users (id,email) values ($1,$2)", [
          duplicate,
          "duplicate@example.test",
        ]);
        await db.query(
          "insert into profiles (id,role,name,student_id) values ($1,'student','DE LA CRUZ, ANA MARIA','TEST-DUP')",
          [duplicate],
        );
        assert.equal(
          (await lookup("de la cruz ana maria")).rows[0].email,
          null,
        );
        await db.query("update profiles set active=false where id=$1", [
          duplicate,
        ]);
        assert.equal(
          (await lookup("de la cruz ana maria")).rows[0].email,
          "student@example.test",
        );
        await db.exec("set role anon");
        try {
          await assert.rejects(
            lookup("de la cruz ana maria"),
            /permission denied/,
          );
        } finally {
          await db.exec("reset role");
        }
        await db.exec(
          await readFile(
            "supabase/migrations/008_admin_gate_camera.sql",
            "utf8",
          ),
        );
        assert.equal(
          (await scan(fresh.credential_id, randomUUID(), admin)).status,
          "already_in",
        );
        await assert.rejects(
          scan(fresh.credential_id, randomUUID(), student),
          /Administrator or gate account required/,
        );
        await db.query(
          "update profiles set must_change_password=true where id=$1",
          [admin],
        );
        await assert.rejects(
          scan(fresh.credential_id, randomUUID(), admin),
          /Administrator or gate account required/,
        );
        await db.query(
          "update profiles set must_change_password=false where id=$1",
          [admin],
        );
      },
    );
  } finally {
    await db.close();
  }
});
