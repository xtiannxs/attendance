// Run: node --env-file=.env.local scripts/create-account.mjs admin email@school.edu
// Password is generated and printed ONCE. Never commit or share the output publicly.
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
const [role, email, ...nameParts] = process.argv.slice(2);
if (
  !["admin", "staff", "gate"].includes(role) ||
  !email ||
  !process.env.SUPABASE_SERVICE_ROLE_KEY ||
  !process.env.NEXT_PUBLIC_SUPABASE_URL
)
  throw new Error(
    "Usage: node --env-file=.env.local scripts/create-account.mjs admin|staff|gate email@school.edu Display Name",
  );
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const password = randomBytes(24).toString("base64url") + "aA!";
const { data, error } = await db.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});
if (error) throw error;
const result = await db
  .from("profiles")
  .insert({
    id: data.user.id,
    name: nameParts.join(" ") || role,
    role,
    must_change_password: true,
  });
if (result.error) {
  await db.auth.admin.deleteUser(data.user.id);
  throw result.error;
}
console.log(
  `Account created: ${email}\nRole: ${role}\nProfile ID: ${data.user.id}\nTemporary password: ${password}\nChange the password on first sign-in.`,
);
