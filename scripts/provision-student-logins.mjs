import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { entries } from "./school-roster.mjs";

const [adminId, selection] = process.argv.slice(2);
if (
  !adminId ||
  !selection ||
  !process.env.NEXT_PUBLIC_SUPABASE_URL ||
  !process.env.SUPABASE_SERVICE_ROLE_KEY
)
  throw new Error(
    "Usage: node --env-file=.env.local scripts/provision-student-logins.mjs ADMIN_PROFILE_UUID --roster|STUDENT_ID",
  );

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: { persistSession: false, autoRefreshToken: false },
  },
);
const { data: admin, error: adminError } = await db
  .from("profiles")
  .select("id")
  .eq("id", adminId)
  .eq("role", "admin")
  .eq("active", true)
  .eq("must_change_password", false)
  .single();
if (adminError || !admin)
  throw new Error(
    "Finish the administrator’s first sign-in before creating student logins.",
  );

async function provision(profile) {
  if (profile.auth_user_id) return;
  if (!profile.active || !profile.qr_only)
    throw new Error("An active QR-only student is required.");
  const email = `student-${profile.id}@attendance.invalid`;
  const password = randomBytes(18).toString("base64url") + "aA!";
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  const linked = await db
    .from("profiles")
    .update({
      auth_user_id: data.user.id,
      qr_only: false,
      must_change_password: true,
    })
    .eq("id", profile.id)
    .is("auth_user_id", null)
    .eq("active", true)
    .eq("qr_only", true)
    .select("id")
    .maybeSingle();
  if (linked.error || !linked.data) {
    // Check whether an interrupted request saved the link before deleting the account.
    const resolved = await db
      .from("profiles")
      .select("auth_user_id")
      .eq("id", profile.id)
      .single();
    if (resolved.error)
      throw new Error(
        "Could not verify the account link. Check the student profile before retrying.",
      );
    if (resolved.data.auth_user_id !== data.user.id) {
      const rollback = await db.auth.admin.deleteUser(data.user.id);
      if (rollback.error) throw rollback.error;
      throw (
        linked.error ??
        new Error("The student profile changed during provisioning.")
      );
    }
  }
  console.log(
    JSON.stringify({
      student_id: profile.student_id,
      name: profile.name,
      email,
      temporary_password: password,
    }),
  );
}

if (selection === "--roster") {
  for (const [name, lrn] of entries) {
    const { data: existing, error } = await db
      .from("profiles")
      .select("*")
      .eq("lrn", lrn)
      .maybeSingle();
    if (error) throw error;
    if (existing) {
      await provision(existing);
      continue;
    }
    const created = await db.rpc("add_qr_student", {
      p_actor: admin.id,
      p_name: name,
      p_lrn: lrn,
      p_grade: "12",
      p_section: "OCI 2",
    });
    if (created.error) throw created.error;
    await provision({ ...created.data.student, auth_user_id: null });
  }
} else {
  const { data, error } = await db
    .from("profiles")
    .select("*")
    .eq("student_id", selection)
    .eq("role", "student")
    .single();
  if (error) throw error;
  await provision(data);
}
