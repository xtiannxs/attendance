import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET, POST } from "../src/app/api/[...path]/route";
import { POST as studentSignIn } from "../src/app/api/student-sign-in/route";
import { defaults, type Profile } from "../src/lib/domain";
import { signStudentQr } from "../src/lib/student-qr";
const secret = "x".repeat(64);
const credential = "16812302-6c54-45fe-b500-663d1e00a975";

test("server endpoints enforce roles, password changes and successful writes", async (t) => {
  const previousFetch = global.fetch;
  const previous = { ...process.env };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.test";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service";
  process.env.STUDENT_QR_SECRET = secret;
  let scanUnavailable = false;
  let gateLocked = false;
  let pendingStudent: Record<string, unknown> = {};
  let studentAccountCreated = false;
  let passwordUpdateStatus = 200;
  let sessionValid = true;
  let nameWriteUnavailable = false;
  const snapshotPages = (url: string) => {
    const offset = Number(new URL(url).searchParams.get("offset") ?? 0);
    return Array.from(
      { length: Math.min(500, Math.max(0, 1001 - offset)) },
      (_, index) => ({ id: String(offset + index) }),
    );
  };
  let profile: Profile = {
    id: "00000000-0000-4000-8000-000000000001",
    student_id: null,
    name: "Test Admin",
    grade: "",
    section: "",
    active: true,
    must_change_password: false,
    role: "admin",
  };
  const calls: {
    url: string;
    body: string;
    method?: string;
    authorization: string | null;
    apikey: string | null;
  }[] = [];
  global.fetch = async (input, init) => {
    const url = String(input),
      body = String(init?.body ?? "");
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      body,
      method: init?.method,
      authorization: headers.get("authorization"),
      apikey: headers.get("apikey"),
    });
    const response = (value: unknown, status = 200) =>
      new Response(value === null ? null : JSON.stringify(value), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    if (url.includes("/gate_access_locks")) {
      if (init?.method === "POST") {
        gateLocked = true;
        return response(null, 201);
      }
      if (init?.method === "DELETE") {
        gateLocked = false;
        return response(null, 204);
      }
      return response(gateLocked ? { auth_user_id: profile.id } : null);
    }
    if (url.includes("/rpc/reserve_student_creation")) {
      const input = JSON.parse(body);
      if (input.p_student_id === "EXISTING-1")
        return response(
          {
            code: "P0001",
            message: "Student ID or LRN already in the directory.",
          },
          400,
        );
      pendingStudent = input;
      studentAccountCreated = false;
      return response({ id: credential });
    }
    if (url.includes("/rpc/student_creation_auth_user"))
      return response(studentAccountCreated ? credential : null);
    if (url.includes("/rpc/finish_student_creation"))
      return response({
        ...profile,
        id: credential,
        role: "student",
        student_id: pendingStudent.p_student_id || "QR-000001",
        name: pendingStudent.p_name,
        lrn: pendingStudent.p_lrn,
        grade: pendingStudent.p_grade,
        section: pendingStudent.p_section,
        qr_only: false,
        must_change_password: true,
      });
    if (url.includes("/auth/v1/admin/users") && init?.method === "POST") {
      studentAccountCreated = true;
      return response({ id: credential });
    }
    if (url.includes("/auth/v1/logout")) return response(null, 204);
    if (url.includes("/auth/v1/admin/users") && init?.method === "PUT") {
      sessionValid = false;
      return response({ id: profile.id });
    }
    if (url.endsWith("/auth/v1/user") && init?.method === "PUT")
      return passwordUpdateStatus === 200
        ? response({ id: profile.id })
        : response(
            { message: "Password update rejected" },
            passwordUpdateStatus,
          );
    if (url.endsWith("/auth/v1/user") && !sessionValid)
      return response(
        { message: "Session not found", code: "session_not_found" },
        401,
      );
    if (url.includes("/auth/v1/user") || url.includes("/auth/v1/admin/users"))
      return response({ id: profile.id, email: "test@school.edu" });
    if (url.includes("/profiles")) {
      if (init?.method === "PATCH") {
        const update = JSON.parse(body);
        if (typeof update.name === "string") {
          if (nameWriteUnavailable)
            return response({ message: "Internal database unavailable" }, 400);
          profile = { ...profile, name: update.name };
          return response({ name: profile.name });
        }
        if (JSON.parse(body).must_change_password === false)
          profile = { ...profile, must_change_password: false };
        return response(null, 204);
      }
      if (new URL(url).searchParams.get("role") === "eq.student")
        return response(snapshotPages(url));
      if (new URL(url).searchParams.has("lrn")) return response([]);
      const filter = new URL(url).searchParams.get("student_id");
      if (filter)
        return response(
          filter.includes("EXISTING-1") ? [{ student_id: "EXISTING-1" }] : [],
        );
      return response(profile);
    }
    if (url.includes("/school_settings")) {
      if (init?.method === "PATCH") return response(null, 204);
      return response({ ...defaults, configured: true });
    }
    if (url.includes("/rpc/student_sign_in_email"))
      return response(
        JSON.parse(body).p_name === "de la cruz ana"
          ? "student@example.test"
          : null,
      );
    if (url.includes("/auth/v1/token")) {
      const credentials = JSON.parse(body);
      if (
        credentials.email !== "student@example.test" &&
        !(
          credentials.email === "test@school.edu" &&
          credentials.password === "Correct-Admin-Password!"
        )
      )
        return response(
          { code: "invalid_credentials", message: "Invalid login credentials" },
          400,
        );
      return response({
        access_token: "test-access",
        refresh_token: "test-refresh",
        expires_in: 3600,
        user: { id: profile.id },
      });
    }
    if (url.includes("/rpc/scan_student_qr"))
      return scanUnavailable
        ? response({ code: "57014", message: "Statement timed out" }, 500)
        : response({
            status: "in",
            masked_name: "Test S.",
            recorded_at: "2026-11-30T00:00:00Z",
          });
    if (url.includes("/rpc/issue_student_qr")) return response(credential);
    if (url.includes("/student_qr_credentials"))
      return response([{ credential_id: credential }]);
    if (url.includes("/attendance_audit")) return response([]);
    if (url.includes("/attendance?")) return response(snapshotPages(url));
    throw new Error(`Unexpected mocked Supabase request: ${url}`);
  };
  const request = async (
    path: string,
    body?: unknown,
    auth = true,
    origin = "https://school.test",
  ) => {
    const req = new NextRequest(`https://school.test/api/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(auth ? { Authorization: "Bearer test-user-token" } : {}),
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return (body === undefined ? GET : POST)(req, {
      params: Promise.resolve({ path: path.split("?")[0].split("/") }),
    });
  };
  try {
    await t.test(
      "administrator can update only their own display name and read it again",
      async () => {
        const original = profile;
        try {
          for (const name of [
            "  Ma. Elena Dela Cruz  ",
            "A",
            "A".repeat(100),
          ]) {
            const start = calls.length;
            const response = await request("account/name", { name });
            assert.equal(response.status, 200);
            assert.equal(response.headers.get("cache-control"), "no-store");
            assert.deepEqual(await response.json(), { name: name.trim() });
            const write = calls
              .slice(start)
              .filter((c) => c.method === "PATCH");
            assert.equal(write.length, 1);
            assert.deepEqual(JSON.parse(write[0].body), { name: name.trim() });
            const query = new URL(write[0].url).searchParams;
            assert.equal(query.get("id"), `eq.${original.id}`);
            assert.equal(query.get("role"), "eq.admin");
            assert.equal(query.get("active"), "eq.true");
            assert.equal(query.get("must_change_password"), "eq.false");
            assert.equal(
              (await (await request("me")).json()).name,
              name.trim(),
            );
            assert.deepEqual({ ...profile, name: original.name }, original);
            assert.ok(
              calls
                .slice(start)
                .every(
                  (c) => !(c.url.includes("/auth/v1/") && c.method !== "GET"),
                ),
            );
          }
        } finally {
          profile = original;
        }
      },
    );
    await t.test(
      "name editing rejects invalid input and field injection before writing",
      async () => {
        for (const body of [
          { name: "" },
          { name: "   " },
          { name: "A".repeat(101) },
          { name: "Two\nLines" },
          { name: "Name", id: credential },
          { name: "Name", role: "student" },
          { name: "Name", email: "other@example.test" },
        ]) {
          const before = calls.length;
          assert.equal((await request("account/name", body)).status, 400);
          assert.ok(calls.slice(before).every((c) => c.method !== "PATCH"));
        }
      },
    );
    await t.test(
      "name editing enforces authentication, administrator role, account state and origin",
      async () => {
        const original = profile;
        try {
          for (const role of ["student", "staff", "gate"] as const) {
            profile = { ...original, role };
            assert.equal(
              (await request("account/name", { name: "Changed Name" })).status,
              403,
            );
          }
          profile = { ...original, must_change_password: true };
          assert.equal(
            (await request("account/name", { name: "Changed Name" })).status,
            403,
          );
          profile = { ...original, active: false };
          assert.equal(
            (await request("account/name", { name: "Changed Name" })).status,
            403,
          );
          profile = original;
          gateLocked = true;
          assert.equal(
            (await request("account/name", { name: "Changed Name" })).status,
            403,
          );
          gateLocked = false;
          assert.equal(
            (await request("account/name", { name: "Changed Name" }, false))
              .status,
            401,
          );
          assert.equal(
            (
              await request(
                "account/name",
                { name: "Changed Name" },
                true,
                "https://other.test",
              )
            ).status,
            403,
          );
          assert.equal(profile.name, original.name);
        } finally {
          profile = original;
          gateLocked = false;
        }
      },
    );
    await t.test(
      "failed name writes return a safe retry message and preserve the original name",
      async () => {
        const original = profile.name;
        nameWriteUnavailable = true;
        try {
          const response = await request("account/name", {
            name: "Changed Name",
          });
          assert.equal(response.status, 503);
          assert.deepEqual(await response.json(), {
            error: "Could not save your name. Refresh and try again.",
          });
          assert.equal(profile.name, original);
        } finally {
          nameWriteUnavailable = false;
        }
      },
    );
    await t.test(
      "CSV import uses the surname password and preserves LRN",
      async () => {
        const response = await request("import", {
          rows: [
            {
              student_id: "IMPORT-TEST-1",
              name: "TEST, LEARNER",
              grade: "12",
              section: "OCI 2",
              email: "learner@example.test",
              lrn: "000000000123",
              temporary_password: "temporary123",
            },
          ],
        });
        assert.equal(response.status, 200);
        assert.equal(
          (await response.json()).results[0].temporary_password,
          "test123",
        );
        const account = calls.findLast(
          (call) =>
            call.url.includes("/auth/v1/admin/users") &&
            call.body.includes("attendance.invalid"),
        );
        assert.equal(JSON.parse(account!.body).password, "test123");
        assert.equal(pendingStudent.p_lrn, "000000000123");
        const manual = await request("students", {
          last_name: "Santos",
          first_name: "Ana Maria",
          middle_initial: "N",
          lrn: "000000000124",
          grade: "12",
          section: "OCI 2",
        });
        assert.equal(manual.status, 201);
        const saved = await manual.json();
        assert.equal(saved.student.name, "SANTOS, ANA MARIA N.");
        assert.equal(saved.student.must_change_password, true);
        assert.equal(saved.student.qr_only, false);
        assert.equal(saved.credentials.temporary_password, "santos123");
        assert.equal(saved.credentials.username, "SANTOS ANA MARIA");
      },
    );
    await t.test(
      "gate lock blocks dashboard APIs until the administrator password is verified",
      async () => {
        assert.equal((await request("gate/lock", {})).status, 200);
        assert.equal((await request("gate/lock", {})).status, 200);
        assert.equal((await (await request("me")).json()).gate_locked, true);
        assert.equal((await request("snapshot")).status, 403);
        assert.equal(
          (await request("settings", { ...defaults, configured: true })).status,
          403,
        );
        assert.equal((await request("gate")).status, 200);
        assert.equal(
          (await request("gate/unlock", { password: "wrong-password" })).status,
          401,
        );
        assert.equal(gateLocked, true);
        assert.equal(
          (
            await request("gate/unlock", {
              password: "Correct-Admin-Password!",
            })
          ).status,
          200,
        );
        assert.equal(gateLocked, false);
        assert.equal((await request("snapshot")).status, 200);
        profile = { ...profile, role: "student" };
        assert.equal((await request("gate/lock", {})).status, 403);
        profile = { ...profile, role: "admin" };
      },
    );
    await t.test(
      "administrator can load gate settings and submit a scan",
      async () => {
        assert.equal((await request("gate")).status, 200);
        assert.equal(
          (
            await request("gate/scan", {
              code: signStudentQr(credential, secret),
              request_id: crypto.randomUUID(),
            })
          ).status,
          200,
        );
      },
    );
    await t.test(
      "localhost password changes use the browser host instead of the server bind address",
      async () => {
        const makeRequest = (origin: string) =>
          POST(
            new NextRequest("http://0.0.0.0:3000/api/password", {
              method: "POST",
              headers: { Host: "localhost:3000", Origin: origin },
              body: JSON.stringify({ password: "A-Temporary-Test-Passphrase" }),
            }),
            { params: Promise.resolve({ path: ["password"] }) },
          );
        // No bearer token was sent. The local request must reach authentication.
        assert.equal((await makeRequest("http://localhost:3000")).status, 401);
        assert.equal((await makeRequest("http://localhost:3001")).status, 403);
        assert.equal((await makeRequest("http://0.0.0.0:3000")).status, 403);
      },
    );
    await t.test(
      "student sign-in normalizes names and only returns session tokens",
      async () => {
        const signIn = (name: string, origin = "https://school.test") =>
          studentSignIn(
            new NextRequest("https://school.test/api/student-sign-in", {
              method: "POST",
              headers: { Origin: origin },
              body: JSON.stringify({
                name,
                password: "Case-Sensitive-Test-Password!",
              }),
            }),
          );
        const result = await signIn("  De la CRUZ,   aNa ");
        assert.equal(result.status, 200);
        assert.equal(result.headers.get("cache-control"), "no-store");
        assert.deepEqual(await result.json(), {
          access_token: "test-access",
          refresh_token: "test-refresh",
        });
        assert.equal((await signIn("Unknown Name")).status, 401);
        assert.equal(
          (await signIn("De la Cruz Ana", "https://elsewhere.test")).status,
          403,
        );
      },
    );
    await t.test(
      "snapshot reads every page for large rosters and attendance reports",
      async () => {
        const response = await request("snapshot?date=2026-12-01");
        assert.equal(response.status, 200);
        const snapshot = await response.json();
        const ids = Array.from({ length: 1001 }, (_, index) => String(index));
        assert.deepEqual(
          snapshot.students.map((row: Profile) => row.id),
          ids,
        );
        assert.deepEqual(
          snapshot.attendance.map((row: { id: string }) => row.id),
          ids,
        );
      },
    );
    await t.test(
      "checks existing CSV IDs without creating accounts and rejects duplicate imports",
      async () => {
        const before = calls.length;
        const checked = await request("import/check", {
          ids: ["EXISTING-1", "NEW-1"],
        });
        assert.equal(checked.status, 200);
        assert.deepEqual(await checked.json(), {
          existing_ids: ["EXISTING-1"],
          existing_lrns: [],
        });
        const imported = await request("import", {
          rows: [
            {
              student_id: "EXISTING-1",
              name: "DEMO, STUDENT",
              lrn: "000000000126",
              grade: "10",
              section: "Emerald",
              email: "demo@example.com",
            },
          ],
        });
        assert.equal(imported.status, 200);
        assert.match(
          (await imported.json()).results[0].error,
          /already in the directory/,
        );
        assert.ok(
          calls
            .slice(before)
            .every((call) => !call.url.includes("/auth/v1/admin/users")),
        );
        profile = { ...profile, role: "student" };
        assert.equal(
          (await request("import/check", { ids: ["EXISTING-1"] })).status,
          403,
        );
        profile = { ...profile, role: "admin" };
      },
    );
    await t.test(
      "missing bearer token is rejected before data access",
      async () => {
        const before = calls.length;
        const response = await request("me", undefined, false);
        assert.equal(response.status, 401);
        assert.equal(calls.length, before);
        assert.equal(response.headers.get("Cache-Control"), "no-store");
      },
    );
    await t.test(
      "administrator can save settings with a null-data update response",
      async () => {
        const response = await request("settings", {
          ...defaults,
          configured: true,
        });
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { ok: true });
      },
    );
    await t.test(
      "student cannot change settings or read gate confirmations",
      async () => {
        profile = { ...profile, role: "student", student_id: "TEST-1" };
        assert.equal(
          (await request("settings", { ...defaults, configured: true })).status,
          403,
        );
        assert.equal((await request("gate")).status, 403);
      },
    );
    await t.test(
      "students can view only their own code and cannot issue codes or submit scans",
      async () => {
        const result = await request("student-qr");
        assert.equal(result.status, 200);
        assert.equal(
          (await result.json()).code,
          signStudentQr(credential, secret),
        );
        assert.match(
          decodeURIComponent(calls.at(-1)!.url),
          new RegExp("student_id=eq." + profile.id),
        );
        assert.equal(
          (await request("student-qr?student_id=" + credential)).status,
          403,
        );
        assert.equal(
          (
            await request("student-qr", {
              student_id: profile.id,
              replace: true,
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await request("gate/scan", {
              code: signStudentQr(credential, secret),
              request_id: crypto.randomUUID(),
            })
          ).status,
          403,
        );
      },
    );
    await t.test(
      "gate validates signed codes and does not accept a client-selected action",
      async () => {
        profile = { ...profile, role: "gate" };
        const requestId = crypto.randomUUID();
        const before = calls.filter((c) =>
          c.url.includes("/rpc/scan_student_qr"),
        ).length;
        assert.equal(
          (
            await request("gate/scan", {
              code: "invalid",
              request_id: requestId,
            })
          ).status,
          400,
        );
        assert.equal(
          calls.filter((c) => c.url.includes("/rpc/scan_student_qr")).length,
          before,
        );
        const response = await request("gate/scan", {
          code: signStudentQr(credential, secret),
          request_id: requestId,
          action: "out",
        });
        assert.equal(response.status, 200);
        assert.deepEqual(JSON.parse(calls.at(-1)!.body), {
          p_gate: profile.id,
          p_credential: credential,
          p_request: requestId,
        });
        assert.deepEqual(await response.json(), {
          status: "in",
          masked_name: "Test S.",
          recorded_at: "2026-11-30T00:00:00Z",
        });
        scanUnavailable = true;
        assert.equal(
          (
            await request("gate/scan", {
              code: signStudentQr(credential, secret),
              request_id: requestId,
            })
          ).status,
          503,
        );
        scanUnavailable = false;
      },
    );
    await t.test(
      "administrator can issue and replace an existing student's QR",
      async () => {
        profile = { ...profile, role: "admin" };
        const response = await request("student-qr", {
          student_id: credential,
          replace: true,
        });
        assert.equal(response.status, 200);
        assert.equal(
          (await response.json()).code,
          signStudentQr(credential, secret),
        );
        assert.equal(JSON.parse(calls.at(-1)!.body).p_replace, true);
        assert.equal(
          (
            await request("gate/scan", {
              code: signStudentQr(credential, secret),
              request_id: crypto.randomUUID(),
            })
          ).status,
          200,
        );
      },
    );
    await t.test(
      "password changes enforce 8–100 characters for every role",
      async () => {
        const original = profile;
        try {
          for (const role of ["student", "staff", "admin", "gate"] as const) {
            profile = { ...original, role, must_change_password: true };
            const before = calls.length;
            for (const password of ["Abc123!", "A".repeat(101)])
              assert.equal(
                (await request("password", { password })).status,
                400,
              );
            assert.ok(
              calls
                .slice(before)
                .every(
                  (call) =>
                    !(
                      call.url.includes("/auth/v1/user") &&
                      call.method === "PUT"
                    ) &&
                    !(
                      call.url.includes("/profiles") &&
                      call.body.includes("must_change_password")
                    ),
                ),
            );
            for (const password of [
              "Abc123!?",
              "A-longer-password-123",
              "A".repeat(100),
            ]) {
              assert.equal(
                (await request("password", { password })).status,
                200,
              );
              const updated = calls.findLast(
                (call) =>
                  call.url.endsWith("/auth/v1/user") && call.method === "PUT",
              );
              assert.equal(JSON.parse(updated!.body).password, password);
            }
          }
        } finally {
          profile = original;
        }
      },
    );
    await t.test(
      "password change preserves the session and only unlocks the profile after success",
      async () => {
        const original = profile;
        try {
          profile = {
            ...original,
            role: "student",
            must_change_password: true,
          };
          const before = calls.length;
          assert.equal(
            (await request("password", { password: "Abcd123!" })).status,
            200,
          );
          assert.equal((await request("me")).status, 200);
          assert.equal(profile.must_change_password, false);
          assert.equal((await request("student-qr")).status, 200);
          const update = calls
            .slice(before)
            .find(
              (call) =>
                call.url.endsWith("/auth/v1/user") && call.method === "PUT",
            );
          assert.equal(update?.authorization, "Bearer test-user-token");
          assert.equal(update?.apikey, "test-anon");
          assert.ok(
            calls
              .slice(before)
              .every((call) => !call.url.includes("/auth/v1/admin/users")),
          );
          for (const status of [400, 401, 429, 503]) {
            profile = { ...profile, must_change_password: true };
            passwordUpdateStatus = status;
            assert.equal(
              (await request("password", { password: "Abcd123!" })).status,
              status,
            );
            assert.equal(profile.must_change_password, true);
          }
        } finally {
          profile = original;
          passwordUpdateStatus = 200;
          sessionValid = true;
        }
      },
    );
    await t.test(
      "temporary-password account can change password but cannot record attendance",
      async () => {
        profile = { ...profile, must_change_password: true };
        assert.equal(
          (
            await request("gate/scan", {
              code: "anything",
              request_id: crypto.randomUUID(),
            })
          ).status,
          403,
        );
        const response = await request("password", {
          password: "a-new-long-password-123",
        });
        assert.equal(response.status, 200);
        const patch = calls.find(
          (c) =>
            c.url.includes("/profiles") &&
            c.body.includes("must_change_password"),
        );
        assert.ok(patch);
      },
    );
    await t.test("inactive account is rejected", async () => {
      profile = { ...profile, active: false };
      assert.equal((await request("me")).status, 403);
      profile = { ...profile, active: true, must_change_password: false };
    });
    await t.test(
      "gate account cannot read full attendance snapshot",
      async () => {
        profile = { ...profile, role: "gate" };
        assert.equal((await request("snapshot")).status, 403);
        const gate = await request("gate");
        assert.equal(gate.status, 200);
        const data = await gate.json();
        assert.equal(data.configured, true);
        assert.equal((await request("student-qr")).status, 403);
      },
    );
    await t.test("cross-origin mutation is rejected", async () => {
      profile = { ...profile, role: "admin" };
      assert.equal(
        (
          await request(
            "settings",
            { ...defaults, configured: true },
            true,
            "https://other.test",
          )
        ).status,
        403,
      );
    });
  } finally {
    global.fetch = previousFetch;
    for (const key of [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
      "STUDENT_QR_SECRET",
    ]) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
