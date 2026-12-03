import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/[...path]/route";

test("student password reset endpoint protects accounts and handles partial failures", async (t) => {
  const originalFetch = global.fetch;
  const previous = { ...process.env };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.test";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-test";
  const actor = randomUUID(),
    actorAuth = randomUUID(),
    student = randomUUID(),
    studentAuth = randomUUID();
  let role = "admin",
    locked = false,
    active = true,
    required = false;
  let target: Record<string, unknown>;
  let providerFailure = false,
    profileFailure = false,
    auditFailure = false;
  let reserveError = "",
    providerCode = "";
  const calls: {
    url: string;
    method: string;
    body: Record<string, unknown>;
    authorization: string | null;
  }[] = [];
  const reset = () => {
    target = {
      id: student,
      auth_user_id: studentAuth,
      name: "LEARNER, TEST",
      student_id: "TEST-001",
      active: true,
      role: "student",
      qr_only: false,
    };
    role = "admin";
    locked = false;
    active = true;
    required = false;
    providerFailure = profileFailure = auditFailure = false;
    reserveError = "";
    providerCode = "";
    calls.length = 0;
  };
  reset();
  global.fetch = async (input, init) => {
    const url = String(input),
      method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push({
      url,
      method,
      body,
      authorization: new Headers(init?.headers).get("authorization"),
    });
    const response = (data: unknown, status = 200) =>
      new Response(status === 204 ? null : JSON.stringify(data), {
        status,
        headers: {
          "Content-Type": "application/json",
          "X-Supabase-Api-Version": "2024-01-01",
        },
      });
    if (url.includes("/auth/v1/token")) {
      if (body.password !== "Correct-admin-password!")
        return response(
          { message: "Invalid credentials", code: "invalid_credentials" },
          400,
        );
      return response({
        access_token: "verification-session",
        refresh_token: "verification-refresh",
        expires_in: 3600,
        user: { id: actorAuth },
      });
    }
    if (url.includes("/auth/v1/logout")) return response(null, 204);
    if (url.includes("/auth/v1/admin/users/"))
      return providerFailure
        ? response(
            {
              message: "Provider rejected password",
              code: providerCode || undefined,
            },
            422,
          )
        : response({ id: studentAuth });
    if (url.endsWith("/auth/v1/user"))
      return response({ id: actorAuth, email: "admin@example.test" });
    if (url.includes("/gate_access_locks"))
      return response(locked ? { auth_user_id: actorAuth } : null);
    if (url.includes("/rpc/begin_student_password_reset"))
      return reserveError
        ? response({ message: reserveError }, 400)
        : response(randomUUID());
    if (url.includes("/student_password_resets"))
      return auditFailure && body.outcome === "completed"
        ? response({ message: "Write failed" }, 400)
        : response(null, 204);
    if (url.includes("/profiles")) {
      if (method === "PATCH")
        return profileFailure
          ? response({ message: "Profile unavailable" }, 400)
          : response({ id: student });
      return response(
        new URL(url).searchParams.has("auth_user_id")
          ? {
              id: actor,
              role,
              active,
              must_change_password: required,
              name: "Office admin",
            }
          : target,
      );
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  const request = (
    body: unknown = {
      student_id: student,
      admin_password: "Correct-admin-password!",
    },
    origin = "https://school.test",
    token = "admin-session",
  ) =>
    POST(
      new NextRequest("https://school.test/api/students/reset-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: origin,
          Authorization: token ? `Bearer ${token}` : "",
        },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ path: ["students", "reset-password"] }) },
    );
  const writes = () =>
    calls.filter(
      (c) =>
        c.url.includes("/auth/v1/admin/users/") ||
        (c.url.includes("/profiles") && c.method === "PATCH"),
    );
  try {
    await t.test(
      "roles, gate lock, required change, origin and input are enforced before reset",
      async () => {
        for (const other of ["student", "staff", "gate"]) {
          reset();
          role = other;
          assert.equal((await request()).status, 403);
          assert.equal(writes().length, 0);
        }
        reset();
        locked = true;
        assert.equal((await request()).status, 403);
        reset();
        required = true;
        assert.equal((await request()).status, 403);
        reset();
        active = false;
        assert.equal((await request()).status, 403);
        reset();
        assert.equal(
          (await request(undefined, "https://evil.test")).status,
          403,
        );
        reset();
        assert.equal((await request(undefined, undefined, "")).status, 401);
        reset();
        assert.equal(
          (await request({ student_id: "bad-id", admin_password: "x" })).status,
          400,
        );
        assert.equal(writes().length, 0);
      },
    );
    await t.test(
      "rejects missing, inactive, QR-only, unlinked and non-student targets",
      async () => {
        for (const change of [
          { active: false },
          { qr_only: true },
          { auth_user_id: null },
          { role: "admin" },
        ]) {
          reset();
          target = { ...target, ...change };
          assert.equal((await request()).status, 400);
          assert.equal(writes().length, 0);
          assert.ok(!calls.some((c) => c.url.includes("/auth/v1/token")));
        }
        reset();
        target = null!;
        assert.equal((await request()).status, 400);
      },
    );
    await t.test(
      "wrong administrator password is audited without changing credentials",
      async () => {
        reset();
        assert.equal(
          (
            await request({
              student_id: student,
              admin_password: "Wrong-password!",
            })
          ).status,
          403,
        );
        assert.equal(writes().length, 0);
        assert.equal(
          calls.findLast((c) => c.url.includes("/student_password_resets"))
            ?.body.outcome,
          "denied",
        );
      },
    );
    await t.test("serializes pending resets and limits attempts", async () => {
      for (const [message, status] of [
        ["A reset is already in progress. Wait a moment and try again.", 409],
        ["Too many reset attempts. Wait 15 minutes and try again.", 429],
      ] as const) {
        reset();
        reserveError = message;
        assert.equal((await request()).status, status);
        assert.equal(writes().length, 0);
      }
    });
    await t.test(
      "success uses linked Auth identity, surname passwords, no-cache and local verification cleanup",
      async () => {
        reset();
        const response = await request();
        assert.equal(response.status, 200);
        const result = await response.json();
        const password = result.temporary_password;
        assert.equal(password, "learner123");
        assert.equal(response.headers.get("cache-control"), "no-store");
        const changes = writes();
        assert.equal(changes.length, 2);
        assert.deepEqual(changes[0].body, { must_change_password: true });
        assert.ok(
          changes[1].url.endsWith(`/auth/v1/admin/users/${studentAuth}`),
        );
        assert.deepEqual(changes[1].body, { password });
        const cleanup = calls.find((c) => c.url.includes("/auth/v1/logout"))!;
        assert.match(cleanup.url, /scope=local/);
        assert.equal(cleanup.authorization, "Bearer verification-session");
        const auditCalls = calls.filter((c) =>
          c.url.includes("/student_password_resets"),
        );
        assert.equal(auditCalls.at(-1)?.body.outcome, "completed");
        assert.ok(!JSON.stringify(auditCalls).includes(password));
        assert.ok(!calls.some((c) => /attendance|student_qr/.test(c.url)));
        reset();
        assert.equal(
          (await (await request()).json()).temporary_password,
          password,
        );
      },
    );
    await t.test(
      "reset uses the current canonical surname, including compound surnames and repeated resets",
      async () => {
        for (const [name, expected] of [
          ["AGUILAR, HENEESSY N.", "aguilar123"],
          ["Dela Cruz, Juan", "delacruz123"],
          ["De La Cruz, Ana M.", "delacruz123"],
        ]) {
          reset();
          target.name = name;
          for (let i = 0; i < 2; i++) {
            const response = await request();
            assert.equal(response.status, 200);
            assert.equal((await response.json()).temporary_password, expected);
          }
        }
        reset();
        target.name = "Unstructured Legacy Name";
        assert.equal((await request()).status, 400);
        assert.equal(writes().length, 0);
      },
    );
    await t.test(
      "provider rejection of a short surname password is clear and never reported as success",
      async () => {
        reset();
        target.name = "UY, TEST";
        providerFailure = true;
        providerCode = "weak_password";
        const response = await request();
        assert.equal(response.status, 400);
        const result = await response.json();
        assert.equal(result.temporary_password, undefined);
        assert.match(result.error, /sign-in service rejected/);
        assert.equal(
          calls.findLast((c) => c.url.includes("/auth/v1/admin/users/"))?.body
            .password,
          "uy123",
        );
        assert.equal(
          calls.findLast((c) => c.url.includes("/student_password_resets"))
            ?.body.outcome,
          "failed",
        );
      },
    );
    await t.test(
      "profile failure never reaches provider; provider or audit failure never leaks credentials",
      async () => {
        for (const failure of ["profile", "provider", "audit"]) {
          reset();
          profileFailure = failure === "profile";
          providerFailure = failure === "provider";
          auditFailure = failure === "audit";
          const response = await request();
          assert.equal(response.status, 503);
          const result = await response.json();
          assert.equal(result.temporary_password, undefined);
          assert.equal(
            calls.findLast((c) => c.url.includes("/student_password_resets"))
              ?.body.outcome,
            "failed",
          );
          if (profileFailure)
            assert.ok(
              !calls.some((c) => c.url.includes("/auth/v1/admin/users/")),
            );
          assert.ok(
            writes().every((c) => c.body.must_change_password !== false),
          );
        }
      },
    );
  } finally {
    global.fetch = originalFetch;
    for (const key of [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ]) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test("password reset audit migration enforces permissions, rate limits and concurrent reservations", async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key,email text)",
    );
    for (const file of (await readdir("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    const actor = randomUUID(),
      student = randomUUID(),
      staff = randomUUID();
    for (const [id, role] of [
      [actor, "admin"],
      [student, "student"],
      [staff, "staff"],
    ]) {
      await db.query("insert into auth.users(id) values($1)", [id]);
      await db.query(
        "insert into profiles(id,name,student_id,role,must_change_password) values($1,'TEST, LEARNER',$2,$3,false)",
        [id, role === "student" ? "TEST-001" : null, role],
      );
    }
    const begin = () =>
      db.query<{ id: string }>(
        "select begin_student_password_reset($1,$2) as id",
        [actor, student],
      );
    await assert.rejects(
      db.query("select begin_student_password_reset($1,$2)", [staff, student]),
      /Administrator/,
    );
    await db.query("insert into gate_access_locks(auth_user_id) values($1)", [
      actor,
    ]);
    await assert.rejects(begin(), /Administrator/);
    await db.exec("delete from gate_access_locks");
    const attempt = (await begin()).rows[0].id;
    await assert.rejects(begin(), /already in progress/);
    await db.query(
      "update student_password_resets set created_at=now()-interval '11 minutes' where id=$1",
      [attempt],
    );
    await begin();
    assert.equal(
      (
        await db.query<{ outcome: string }>(
          "select outcome from student_password_resets where id=$1",
          [attempt],
        )
      ).rows[0].outcome,
      "failed",
    );
    for (let i = 0; i < 8; i++) {
      await db.exec(
        "update student_password_resets set outcome='denied',finished_at=now() where outcome='started'",
      );
      await begin();
    }
    await db.exec(
      "update student_password_resets set outcome='denied' where outcome='started'",
    );
    await assert.rejects(begin(), /Too many reset attempts/);
    await db.exec("set role authenticated");
    await assert.rejects(
      db.query("select * from student_password_resets"),
      /permission denied/,
    );
    await assert.rejects(begin(), /permission denied/);
    await db.exec("reset role");
    const columns = (
      await db.query<{ column_name: string }>(
        "select column_name from information_schema.columns where table_name='student_password_resets'",
      )
    ).rows.map((r) => r.column_name);
    assert.deepEqual(
      columns.sort(),
      [
        "id",
        "actor_id",
        "student_id",
        "created_at",
        "finished_at",
        "outcome",
      ].sort(),
    );
  } finally {
    await db.close();
  }
});
