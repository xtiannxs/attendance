// School administrator recovery tool. Does not change the role or activate an account.
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
const studentId = process.argv[2];
if (!studentId)
  throw new Error(
    "Usage: node --env-file=.env.local scripts/reset-password.mjs STUDENT_ID",
  );
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const { data, error } = await db
  .from("profiles")
  .select("id,name,auth_user_id")
  .eq("student_id", studentId)
  .single();
if (error) throw error;
if (!data.auth_user_id)
  throw new Error("This student uses a QR code and has no sign-in password.");
const password = randomBytes(24).toString("base64url") + "aA!";
const result = await db.auth.admin.updateUserById(data.auth_user_id, { password });
if (result.error) throw result.error;
const update = await db
  .from("profiles")
  .update({ must_change_password: true })
  .eq("id", data.id);
if (update.error) throw update.error;
console.log(
  `Temporary password for ${data.name}: ${password}\nDistribute privately. A password change is required on next sign-in.`,
);
