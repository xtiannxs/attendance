import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { signStudentQr, verifyStudentQr } from "@/lib/student-qr";
import { lrnPattern, schoolDate, type Profile } from "@/lib/domain";
import { createStudent } from "@/lib/create-student";
import { normalizeStudentInput } from "@/lib/student-input";
import { isSameOrigin } from "@/lib/request-origin";
import { resetStudentPassword } from "@/lib/reset-student-password";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) =>
      !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v,
    "Invalid date",
  );
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const lrn = z.string().trim().regex(lrnPattern, "Enter a 12-digit LRN.");
const studentId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,40}$/);
const creationRequest = z
  .object({ request_id: z.uuid().optional() })
  .passthrough();

function fail(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}
async function handle(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  try {
    if (
      !process.env.SUPABASE_SERVICE_ROLE_KEY ||
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    )
      fail("Live mode is not configured. Follow README setup.", 503);
    if (
      req.method === "POST" &&
      req.headers.get("origin") &&
      !isSameOrigin(req)
    )
      fail("Cross-origin request rejected.", 403);
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
    if (!token) fail("Sign in to continue.", 401);
    const { data: userData, error: authError } = await db.auth.getUser(token);
    if (authError && (authError.status === 0 || (authError.status ?? 0) >= 500))
      fail("School sign-in is temporarily unavailable.", 503);
    if (authError || !userData.user)
      fail("Your session has expired. Sign in again.", 401);
    const { data: profile, error: profileError } = await db
      .from("profiles")
      .select("*")
      .eq("auth_user_id", userData.user!.id)
      .single();
    if (profileError && profileError.code !== "PGRST116")
      fail("School account information is temporarily unavailable.", 503);
    if (!profile?.active)
      fail("Your school account is inactive or missing.", 403);
    const p = profile as Profile;
    const path = (await context.params).path.join("/");
    if (p.role === "admin") {
      const lock = await db
        .from("gate_access_locks")
        .select("auth_user_id")
        .eq("auth_user_id", userData.user!.id)
        .maybeSingle();
      if (lock.error) fail("Could not verify gate access. Try again.", 503);
      p.gate_locked = !!lock.data;
      if (
        p.gate_locked &&
        !["me", "gate", "gate/scan", "gate/lock", "gate/unlock"].includes(path)
      )
        fail("Enter your administrator password to exit scanning mode.", 403);
    }
    if (p.must_change_password && path !== "password" && path !== "me")
      fail("Change your temporary password before continuing.", 403);
    const staff = () => {
      if (!["staff", "admin"].includes(p.role))
        fail("Staff access required.", 403);
    };
    const admin = () => {
      if (p.role !== "admin") fail("Administrator access required.", 403);
    };
    const gate = () => {
      if (p.role !== "gate" && p.role !== "admin")
        fail("Administrator or gate account required.", 403);
    };
    const qrSecret = () => {
      const secret = process.env.STUDENT_QR_SECRET ?? "";
      if (secret.length < 32)
        fail("Student QR signing is not configured.", 503);
      return secret;
    };
    const checked = async <T>(
      promise: PromiseLike<{ data: T; error: { message: string } | null }>,
    ) => {
      const r = await promise;
      if (r.error) fail(r.error.message);
      // Supabase updates intentionally return null unless .select() is requested.
      // Single-row reads use .single(), which reports missing rows as errors.
      return r.data as NonNullable<T>;
    };
    async function readPages<T>(
      read: (
        from: number,
        to: number,
      ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
    ) {
      const pageSize = 500;
      const rows: T[] = [];
      for (let from = 0; ; from += pageSize) {
        const page = await checked(read(from, from + pageSize - 1));
        rows.push(...page);
        if (page.length < pageSize) return rows;
      }
    }
    async function findExistingStudentIds(ids: string[]) {
      const existing: string[] = [];
      for (let i = 0; i < ids.length; i += 50) {
        const matches = await checked(
          db
            .from("profiles")
            .select("student_id")
            .in("student_id", ids.slice(i, i + 50)),
        );
        existing.push(...matches.map((row) => row.student_id as string));
      }
      return existing;
    }
    if (req.method === "GET") {
      if (path === "me") return NextResponse.json(p);
      if (path === "gate") {
        gate();
        qrSecret();
        const settings = await checked(
          db
            .from("school_settings")
            .select("school_name,timezone,configured")
            .eq("id", 1)
            .single(),
        );
        if (!settings.configured)
          fail("Ask an administrator to configure school hours first.");
        return NextResponse.json(settings);
      }
      if (path === "student-qr") {
        const target = req.nextUrl.searchParams.get("student_id");
        if (target !== null) admin();
        else if (p.role !== "student") fail("Student account required.", 403);
        const secret = qrSecret();
        const { data, error } = await db
          .from("student_qr_credentials")
          .select("credential_id")
          .eq("student_id", target === null ? p.id : z.uuid().parse(target))
          .maybeSingle();
        if (error) fail(error.message);
        return NextResponse.json({
          code: data ? signStudentQr(data.credential_id, secret) : null,
        });
      }
      if (path === "snapshot") {
        if (p.role === "gate")
          fail("Gate accounts can only access the gate display.", 403);
        const settings = await checked(
          db.from("school_settings").select("*").eq("id", 1).single(),
        );
        const selected = date.parse(
          req.nextUrl.searchParams.get("date") ??
            schoolDate(new Date(), settings.timezone),
        );
        let query = db
          .from("attendance")
          .select("*")
          .in(
            "school_date",
            p.role === "student"
              ? [selected, schoolDate(new Date(), settings.timezone)]
              : [selected],
          );
        if (p.role === "student") query = query.eq("student_id", p.id);
        const orderedAttendance = query
          .order("time_in", { ascending: false })
          .order("id");
        const attendance = await readPages((from, to) =>
          orderedAttendance.range(from, to),
        );
        const students =
          p.role === "student"
            ? [p]
            : await readPages((from, to) =>
                db
                  .from("profiles")
                  .select("*")
                  .eq("role", "student")
                  .order("created_at", { ascending: false })
                  .order("name")
                  .order("id")
                  .range(from, to),
              );
        const audit =
          p.role === "student"
            ? []
            : await checked(
                db
                  .from("attendance_audit")
                  .select("*")
                  .order("created_at", { ascending: false })
                  .limit(50),
              );
        const actors = audit.length
          ? await checked(
              db
                .from("profiles")
                .select("id,name")
                .in("id", [...new Set(audit.map((entry) => entry.actor_id))]),
            )
          : [];
        return NextResponse.json({
          profile: p,
          settings,
          attendance,
          students,
          audit: audit.map((entry) => ({
            ...entry,
            actor_name:
              actors.find((actor) => actor.id === entry.actor_id)?.name ?? null,
          })),
        });
      }
      fail("Unknown endpoint.", 404);
    }
    const text = await req.text();
    if (text.length > 500000) fail("Request too large.", 413);
    const body = JSON.parse(text);
    if (path === "account/name") {
      admin();
      const input = z
        .object({
          name: z
            .string()
            .trim()
            .min(1, "Enter your display name.")
            .max(100, "Use 100 characters or fewer.")
            .regex(
              /^[^\u0000-\u001f\u007f]+$/,
              "Use a single line for your display name.",
            ),
        })
        .strict()
        .parse(body);
      const result = await db
        .from("profiles")
        .update({ name: input.name })
        .eq("id", p.id)
        .eq("role", "admin")
        .eq("active", true)
        .eq("must_change_password", false)
        .select("name")
        .single();
      if (result.error || !result.data)
        fail("Could not save your name. Refresh and try again.", 503);
      return NextResponse.json({ name: result.data.name });
    }
    if (path === "students/reset-password") {
      admin();
      const input = z
        .object({
          student_id: z.uuid(),
          admin_password: z.string().min(1).max(100),
        })
        .parse(body);
      const resetDb = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        {
          auth: { persistSession: false, autoRefreshToken: false },
          global: {
            fetch: (input, init) =>
              fetch(input, { ...init, signal: AbortSignal.timeout(15000) }),
          },
        },
      );
      return NextResponse.json(
        await resetStudentPassword(
          resetDb,
          {
            id: p.id,
            authId: userData.user!.id,
            email: userData.user!.email!,
          },
          input.student_id,
          input.admin_password,
        ),
      );
    }
    if (path === "gate/lock") {
      admin();
      const result = await db
        .from("gate_access_locks")
        .upsert({ auth_user_id: userData.user!.id });
      if (result.error)
        fail("Could not start locked scanning mode. Try again.", 503);
      return NextResponse.json({ ok: true });
    }
    if (path === "gate/unlock") {
      admin();
      const { password } = z
        .object({ password: z.string().min(1).max(100) })
        .parse(body);
      const auth = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { auth: { persistSession: false, autoRefreshToken: false } },
      );
      const verified = await auth.auth.signInWithPassword({
        email: userData.user!.email!,
        password,
      });
      if (verified.error?.status === 429)
        fail("Too many attempts. Wait a moment and try again.", 429);
      if (
        verified.error ||
        verified.data.user?.id !== userData.user!.id ||
        !verified.data.session
      )
        fail("Password could not be verified. Check it and try again.", 401);
      const cleanup = await db.auth.admin.signOut(
        verified.data.session.access_token,
        "local",
      );
      if (cleanup.error) fail("Could not finish verification. Try again.", 503);
      const unlocked = await db
        .from("gate_access_locks")
        .delete()
        .eq("auth_user_id", userData.user!.id);
      if (unlocked.error) fail("Could not exit scanning mode. Try again.", 503);
      return NextResponse.json({ ok: true });
    }
    if (path === "password") {
      const { password } = z
        .object({ password: z.string().min(8).max(100) })
        .parse(body);
      // Updating as the current user preserves this session. An admin password
      // reset invalidates every session, including the one using this form.
      let updated: Response;
      try {
        updated = await fetch(
          `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/user`,
          {
            method: "PUT",
            headers: {
              apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ password }),
            cache: "no-store",
            signal: AbortSignal.timeout(15000),
          },
        );
      } catch {
        fail(
          "Could not reach school sign-in. Check your connection and try again.",
          503,
        );
      }
      if (!updated.ok) {
        const error = await updated.json().catch(() => null);
        if (updated.status === 401)
          fail("Your session has expired. Sign in again.", 401);
        if (updated.status === 429)
          fail("Too many attempts. Wait a moment and try again.", 429);
        if (updated.status >= 500)
          fail("School sign-in is temporarily unavailable. Try again.", 503);
        fail(
          error?.msg ||
            error?.message ||
            "Could not change your password. Try again.",
        );
      }
      await checked(
        db
          .from("profiles")
          .update({ must_change_password: false })
          .eq("id", p.id),
      );
      return NextResponse.json({ ok: true });
    }
    if (path === "student-qr") {
      admin();
      const input = z
        .object({ student_id: z.uuid(), replace: z.boolean() })
        .parse(body);
      const secret = qrSecret();
      const id = await checked(
        db.rpc("issue_student_qr", {
          p_actor: p.id,
          p_student: input.student_id,
          p_replace: input.replace,
        }),
      );
      return NextResponse.json({ code: signStudentQr(id, secret) });
    }
    if (path === "gate/scan") {
      gate();
      const input = z
        .object({ code: z.string().max(120), request_id: z.uuid() })
        .parse(body);
      const credential = verifyStudentQr(input.code, qrSecret());
      if (!credential) fail("Use the personal QR code issued by your school.");
      const { data: result, error } = await db.rpc("scan_student_qr", {
        p_gate: p.id,
        p_credential: credential,
        p_request: input.request_id,
      });
      if (error?.code === "P0001") fail(error.message);
      if (error || !result)
        fail("Attendance service could not confirm the scan.", 503);
      return NextResponse.json(result);
    }
    if (path === "settings") {
      admin();
      const settings = z
        .object({
          school_name: z.string().trim().min(2).max(100),
          timezone: z.string().refine((v) => {
            try {
              new Intl.DateTimeFormat("en", { timeZone: v });
              return true;
            } catch {
              return false;
            }
          }, "Invalid timezone"),
          start_time: time,
          late_minutes: z.number().int().min(0).max(180),
          arrival_cutoff: time,
          school_days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
          holidays: z.array(date).max(500),
          configured: z.literal(true),
        })
        .refine(
          (s) => s.arrival_cutoff >= s.start_time,
          "Arrival cutoff must be at or after school start.",
        )
        .parse(body);
      await checked(db.from("school_settings").update(settings).eq("id", 1));
      return NextResponse.json({ ok: true });
    }
    if (path === "correct") {
      staff();
      const input = z
        .object({
          student_id: z.uuid(),
          school_date: date,
          time_in: time,
          time_out: time.nullable(),
          reason: z.string().trim().min(5).max(500),
        })
        .refine(
          (v) => !v.time_out || v.time_out >= v.time_in,
          "Time Out must follow Time In.",
        )
        .parse(body);
      const record = await checked(
        db.rpc("correct_attendance", {
          p_actor: p.id,
          p_student: input.student_id,
          p_date: input.school_date,
          p_in: input.time_in,
          p_out: input.time_out,
          p_reason: input.reason,
        }),
      );
      return NextResponse.json(record);
    }
    if (path === "students") {
      admin();
      qrSecret();
      const created = await createStudent(
        db,
        p.id,
        creationRequest.parse(body),
      );
      return NextResponse.json(created, { status: 201 });
    }

    if (path === "students/update") {
      admin();
      const input = z
        .object({
          id: z.uuid(),
          name: z.string().trim().min(1).max(100),
          lrn: lrn.nullable(),
          grade: z.string().trim().min(1, "Enter the student's grade.").max(30),
          section: z
            .string()
            .trim()
            .min(1, "Enter the student's section.")
            .max(40),
        })
        .parse(body);
      const { data, error } = await db
        .from("profiles")
        .update({
          name: input.name,
          lrn: input.lrn,
          grade: input.grade,
          section: input.section,
        })
        .eq("id", input.id)
        .eq("role", "student")
        .select("id")
        .maybeSingle();
      if (error?.code === "23505")
        fail("A student with this LRN already exists.", 409);
      if (error?.code === "23514")
        fail("This student requires a valid 12-digit LRN.");
      if (error) fail("Could not save the student. Try again.", 503);
      if (!data) fail("Student not found.", 404);
      return NextResponse.json({ ok: true });
    }
    if (path === "student-lrn") {
      admin();
      const input = z.object({ id: z.uuid(), lrn }).parse(body);
      const { data, error } = await db
        .from("profiles")
        .update({ lrn: input.lrn })
        .eq("id", input.id)
        .eq("role", "student")
        .select("id")
        .maybeSingle();
      if (error?.code === "23505")
        fail("A student with this LRN already exists.", 409);
      if (error) fail("Could not save the LRN. Try again.", 503);
      if (!data) fail("Student not found.", 404);
      return NextResponse.json({ ok: true });
    }
    if (path === "student-state") {
      admin();
      const input = z.object({ id: z.uuid(), active: z.boolean() }).parse(body);
      await checked(
        db
          .from("profiles")
          .update({ active: input.active })
          .eq("id", input.id)
          .eq("role", "student"),
      );
      return NextResponse.json({ ok: true });
    }
    if (path === "import/check") {
      admin();
      const ids = z
        .array(studentId)
        .max(1000)
        .parse(body.ids ?? []);
      const lrns = z
        .array(lrn)
        .max(1000)
        .parse(body.lrns ?? []);
      const existingLrns: string[] = [];
      for (let i = 0; i < lrns.length; i += 50) {
        const matches = await checked(
          db
            .from("profiles")
            .select("lrn")
            .in("lrn", lrns.slice(i, i + 50)),
        );
        existingLrns.push(...matches.map((row) => row.lrn as string));
      }
      return NextResponse.json({
        existing_ids: await findExistingStudentIds([...new Set(ids)]),
        existing_lrns: existingLrns,
      });
    }
    if (path === "import") {
      admin();
      qrSecret();
      const rows = z.array(creationRequest).min(1).max(20).parse(body.rows);
      const normalized = rows.map((row) => ({
        ...normalizeStudentInput(row),
        request_id: row.request_id,
      }));
      const ids = new Set<string>(),
        lrns = new Set<string>();
      for (const row of normalized) {
        if ((row.student_id && ids.has(row.student_id)) || lrns.has(row.lrn))
          fail("Student ID or LRN repeated in this file.");
        if (row.student_id) ids.add(row.student_id);
        lrns.add(row.lrn);
      }
      // Existing IDs are rejected by the reservation RPC as well. Its stable
      // request ID allows an interrupted creation to finish safely.
      const results: Record<string, string>[] = [];
      for (const row of normalized) {
        try {
          const created = await createStudent(db, p.id, row);
          results.push({
            student_id: created.student.student_id!,
            name: created.student.name,
            status: "Student login and QR ready",
            ...(created.credentials ?? {}),
          });
        } catch (error) {
          results.push({
            student_id: row.student_id ?? row.lrn,
            name: row.name,
            error: (error as Error).message,
          });
        }
      }
      return NextResponse.json(
        { results },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    fail("Unknown endpoint.", 404);
  } catch (error) {
    const e = error as Error & { status?: number };
    return NextResponse.json(
      {
        error:
          error instanceof z.ZodError
            ? error.issues
                .map((i) => `${i.path.join(".")}: ${i.message}`)
                .join("; ")
            : e.message || "Unexpected error.",
      },
      { status: e.status ?? 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const response = await handle(req, context);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
export const POST = GET;
