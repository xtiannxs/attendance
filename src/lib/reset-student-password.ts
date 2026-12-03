import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { studentTemporaryPassword } from "./student-input";

function fail(message: string, status = 503): never {
  throw Object.assign(new Error(message), { status });
}

export async function resetStudentPassword(
  db: SupabaseClient,
  actor: { id: string; authId: string; email: string },
  studentId: string,
  administratorPassword: string,
) {
  const target = await db
    .from("profiles")
    .select("id,student_id,name,role,active,qr_only,auth_user_id")
    .eq("id", studentId)
    .maybeSingle();
  if (target.error) fail("Could not check the student account. Try again.");
  const student = target.data;
  if (
    !student ||
    student.role !== "student" ||
    !student.active ||
    student.qr_only ||
    !student.auth_user_id
  )
    fail(
      "An active student sign-in account is required. Check the student record.",
      400,
    );

  const reserved = await db.rpc("begin_student_password_reset", {
    p_actor: actor.id,
    p_student: studentId,
  });
  if (reserved.error || !reserved.data) {
    const message = reserved.error?.message ?? "";
    if (message.startsWith("Too many reset attempts.")) fail(message, 429);
    if (message.startsWith("A reset is already in progress."))
      fail(message, 409);
    fail("Could not start the password reset. Refresh and try again.");
  }
  const attempt = reserved.data as string;
  let outcome: "completed" | "denied" | "failed" = "failed";
  let auditSaved = false;
  try {
    const auth = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          fetch: (input, init) =>
            fetch(input, { ...init, signal: AbortSignal.timeout(15000) }),
        },
      },
    );
    const verified = await auth.auth.signInWithPassword({
      email: actor.email,
      password: administratorPassword,
    });
    if (verified.error?.status === 429)
      fail("Too many attempts. Wait a moment and try again.", 429);
    // Dispose only the verification session, never the administrator's original session.
    if (verified.data.session) {
      const cleanup = await db.auth.admin.signOut(
        verified.data.session.access_token,
        "local",
      );
      if (cleanup.error)
        fail("Could not finish administrator verification. Try again.");
    }
    if (
      verified.error ||
      verified.data.user?.id !== actor.authId ||
      !verified.data.session
    ) {
      outcome = "denied";
      fail(
        "Administrator password could not be verified. Check it and try again.",
        403,
      );
    }
    let password: string;
    try {
      password = studentTemporaryPassword(student.name);
    } catch {
      fail(
        "Edit this student's last name and first name before resetting their password.",
        400,
      );
    }
    // Fail closed if the provider is unavailable after the profile write.
    const required = await db
      .from("profiles")
      .update({ must_change_password: true })
      .eq("id", studentId)
      .eq("auth_user_id", student.auth_user_id)
      .eq("role", "student")
      .eq("active", true)
      .eq("qr_only", false)
      .select("id")
      .single();
    if (required.error || !required.data)
      fail("Could not prepare the student account. Refresh and try again.");
    const changed = await db.auth.admin.updateUserById(student.auth_user_id, {
      password,
    });
    if (changed.error?.code === "weak_password")
      fail(
        "The school's sign-in service rejected the last-name password format for this student. Contact the system administrator.",
        400,
      );
    if (changed.error)
      fail(
        "Password reset could not be confirmed. Retry the reset and confirm it succeeds before sharing the temporary password.",
      );
    const saved = await db
      .from("student_password_resets")
      .update({ outcome: "completed", finished_at: new Date().toISOString() })
      .eq("id", attempt);
    if (saved.error)
      fail(
        "The password may have changed, but the reset could not be confirmed. Retry the reset and confirm it succeeds before sharing the temporary password.",
      );
    auditSaved = true;
    outcome = "completed";
    return { temporary_password: password };
  } catch (error) {
    if (error instanceof Error && "status" in error) throw error;
    fail(
      "Password reset could not be confirmed. Retry the reset and confirm it succeeds before sharing the temporary password.",
    );
  } finally {
    if (!auditSaved) {
      // No provider errors or credentials are persisted in the audit trail.
      try {
        await db
          .from("student_password_resets")
          .update({ outcome, finished_at: new Date().toISOString() })
          .eq("id", attempt);
      } catch {
        /* A stale reservation expires safely in the reservation RPC. */
      }
    }
  }
}
