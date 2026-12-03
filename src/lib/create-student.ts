import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "./domain";
import {
  normalizeStudentInput,
  studentTemporaryPassword,
} from "./student-input";

export async function createStudent(
  db: SupabaseClient,
  actor: string,
  row: Record<string, unknown>,
) {
  const input = normalizeStudentInput(row);
  const password = studentTemporaryPassword(input.name);
  const reserved = await db.rpc("reserve_student_creation", {
    p_actor: actor,
    p_request: row.request_id ?? crypto.randomUUID(),
    p_name: input.name,
    p_lrn: input.lrn,
    p_grade: input.grade,
    p_section: input.section,
    p_student_id: input.student_id ?? null,
  });
  if (reserved.error || !reserved.data)
    throw new Error(
      reserved.error?.message ??
        "Could not reserve student setup. Retry the same student.",
    );
  const job = reserved.data as { id: string };
  let account = await db.rpc("student_creation_auth_user", {
    p_actor: actor,
    p_job: job.id,
  });
  if (account.error)
    throw new Error("Could not check the pending login. Retry this student.");
  if (!account.data) {
    const created = await db.auth.admin.createUser({
      email: `student-${job.id}@attendance.invalid`,
      password,
      email_confirm: true,
    });
    // A retry or concurrent request may have created the same internal account.
    account = await db.rpc("student_creation_auth_user", {
      p_actor: actor,
      p_job: job.id,
    });
    if (account.error || !account.data)
      throw new Error(
        created.error?.message ??
          "Login creation could not be confirmed. Retry this student.",
      );
  }
  const finished = await db.rpc("finish_student_creation", {
    p_actor: actor,
    p_job: job.id,
    p_auth: account.data,
  });
  if (finished.error || !finished.data)
    throw new Error(
      finished.error?.message ??
        "Student setup is pending. Retry the same student.",
    );
  const student = finished.data as Profile;
  return {
    student,
    credentials: student.must_change_password
      ? {
          username:
            input.name.split(",")[0] +
            " " +
            input.name
              .split(",")[1]
              .trim()
              .replace(/\s+\p{L}\p{M}*\.$/u, ""),
          student_id: student.student_id!,
          temporary_password: password,
        }
      : undefined,
  };
}
