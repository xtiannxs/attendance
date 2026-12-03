import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

test("PostgreSQL migration, attendance lifecycle, permissions and audit trail", async (t) => {
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    await db.exec(
      `create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key);`,
    );
    await db.exec(
      await readFile("supabase/migrations/001_attendance.sql", "utf8"),
    );
    const admin = "00000000-0000-4000-8000-000000000001",
      student = "00000000-0000-4000-8000-000000000002",
      other = "00000000-0000-4000-8000-000000000003",
      gate = "00000000-0000-4000-8000-000000000004";
    for (const [id, role] of [
      [admin, "admin"],
      [student, "student"],
      [other, "student"],
      [gate, "gate"],
    ]) {
      await db.query("insert into auth.users values($1)", [id]);
      await db.query(
        "insert into profiles(id,student_id,name,role,must_change_password) values($1,$2,'Test Student',$3,false)",
        [id, role === "student" ? id : null, role],
      );
    }
    await t.test("unconfigured school rejects attendance", async () => {
      await assert.rejects(
        db.query("select record_attendance($1,'in')", [student]),
        /configured/,
      );
    });
    await db.exec(
      "update school_settings set configured=true,school_days='{0,1,2,3,4,5,6}',start_time='00:00',late_minutes=0",
    );
    await t.test("Time Out before arrival is rejected", async () => {
      await assert.rejects(
        db.query("select record_attendance($1,'out')", [student]),
        /Time In/,
      );
    });
    await t.test(
      "100 queued submissions produce one arrival and one gate event",
      async () => {
        await Promise.all(
          Array.from({ length: 100 }, () =>
            db.query("select record_attendance($1,'in')", [student]),
          ),
        );
        assert.equal(
          (
            await db.query<{ count: number }>(
              "select count(*)::int as count from attendance",
            )
          ).rows[0].count,
          1,
        );
        assert.equal(
          (
            await db.query<{ count: number }>(
              "select count(*)::int as count from gate_events",
            )
          ).rows[0].count,
          1,
        );
        assert.equal(
          (await db.query<{ late: boolean }>("select late from attendance"))
            .rows[0].late,
          true,
        );
      },
    );
    await t.test(
      "departure retries preserve one departure and code",
      async () => {
        await db.query("select record_attendance($1,'out')", [student]);
        const before = (await db.query("select * from attendance")).rows[0];
        await db.query("select record_attendance($1,'out')", [student]);
        await db.query("select record_attendance($1,'in')", [student]);
        assert.deepEqual(
          (await db.query("select * from attendance")).rows[0],
          before,
        );
        assert.equal(
          (
            await db.query<{ count: number }>(
              "select count(*)::int as count from gate_events",
            )
          ).rows[0].count,
          2,
        );
      },
    );
    await t.test("holiday blocks new attendance", async () => {
      await db.exec(
        "update school_settings set holidays=array[(now() at time zone timezone)::date::text]",
      );
      await assert.rejects(
        db.query("select record_attendance($1,'in')", [other]),
        /No school/,
      );
      await db.exec("update school_settings set holidays='{}'");
    });
    await t.test(
      "inactive and temporary-password accounts are blocked",
      async () => {
        await db.query("update profiles set active=false where id=$1", [other]);
        await assert.rejects(
          db.query("select record_attendance($1,'in')", [other]),
          /unavailable/,
        );
        await db.query(
          "update profiles set active=true,must_change_password=true where id=$1",
          [other],
        );
        await assert.rejects(
          db.query("select record_attendance($1,'in')", [other]),
          /unavailable/,
        );
        await db.query(
          "update profiles set must_change_password=false where id=$1",
          [other],
        );
      },
    );
    await t.test("corrections preserve original record and actor", async () => {
      const before = (
        await db.query<{ id: string }>(
          "select * from attendance where student_id=$1",
          [student],
        )
      ).rows[0];
      await db.query(
        "select correct_attendance($1,$2,(now() at time zone 'Asia/Manila')::date,'00:00'::time,null::time,'Verified phone failure')",
        [admin, student],
      );
      const audits = (
        await db.query<{
          before_record: { id: string };
          after_record: { time_out: null };
          actor_id: string;
        }>("select * from attendance_audit")
      ).rows;
      assert.equal(audits.length, 1);
      assert.equal(audits[0].before_record.id, before.id);
      assert.equal(audits[0].after_record.time_out, null);
      assert.equal(audits[0].actor_id, admin);
    });
    await t.test(
      "students and gate accounts cannot correct attendance",
      async () => {
        for (const actor of [student, gate])
          await assert.rejects(
            db.query(
              "select correct_attendance($1,$2,current_date,'00:00'::time,null::time,'Unauthorized change')",
              [actor, student],
            ),
            /Staff access/,
          );
      },
    );
    await t.test(
      "anonymous and authenticated roles cannot read tables or invoke RPCs",
      async () => {
        for (const role of ["anon", "authenticated"]) {
          await db.exec(`set role ${role}`);
          try {
            await assert.rejects(
              db.query("select * from profiles"),
              /permission denied/,
            );
            await assert.rejects(
              db.query("select * from attendance"),
              /permission denied/,
            );
            await assert.rejects(
              db.query("select record_attendance($1,'in')", [student]),
              /permission denied/,
            );
          } finally {
            await db.exec("reset role");
          }
        }
      },
    );
    await t.test(
      "future corrections and backwards times are rejected",
      async () => {
        await assert.rejects(
          db.query(
            "select correct_attendance($1,$2,current_date+2,'00:00'::time,null::time,'Future attendance')",
            [admin, student],
          ),
          /Future|future/,
        );
        await assert.rejects(
          db.query(
            "select correct_attendance($1,$2,current_date-1,'08:00'::time,'07:00'::time,'Invalid departure')",
            [admin, student],
          ),
          /follow/,
        );
      },
    );
  } finally {
    await db.close();
  }
});
