import { randomBytes } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";

const [project, setupMode] = process.argv.slice(2);
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!/^[a-z]{20}$/.test(project ?? "") || !token?.startsWith("sbp_")) {
  throw new Error("Provide the Supabase project reference and a temporary management access token.");
}

async function management(path, method = "GET", body) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${project}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Supabase ${method} ${path} returned HTTP ${response.status}.`);
  return response.status === 204 ? null : response.json();
}

const keys = await management("/api-keys?reveal=true");
const publishable = keys.find((key) => key.type === "publishable")?.api_key ?? keys.find((key) => key.name === "anon")?.api_key;
const secret = keys.find((key) => key.type === "secret" && key.api_key?.startsWith("sb_secret_"))?.api_key ?? keys.find((key) => key.name === "service_role")?.api_key;
if (!publishable || !secret) throw new Error("This token could not retrieve the project's publishable and server keys.");

const [state] = await management("/database/query", "POST", {
  query: "select to_regclass('public.profiles') is not null as initialized, to_regprocedure('public.student_sign_in_email(text)') is not null as complete",
  read_only: true,
});
if (state.initialized && !state.complete) throw new Error("The project already has a partial attendance schema. Review its migrations before continuing.");
if (setupMode !== "--signups-disabled-in-dashboard")
  await management("/config/auth", "PATCH", { disable_signup: true });
const auth = await fetch(`https://${project}.supabase.co/auth/v1/settings`, {
  headers: { apikey: publishable }, signal: AbortSignal.timeout(15000),
});
if (!auth.ok || (await auth.json()).disable_signup !== true)
  throw new Error("Could not verify that public sign-ups were disabled.");

if (!state.complete) {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const names = (await readdir(directory)).filter((name) => /^\d+_.*\.sql$/.test(name)).sort();
  const statements = await Promise.all(names.map((name) => readFile(new URL(name, directory), "utf8")));
  await management("/database/query", "POST", { query: `begin;\n${statements.join("\n")}\ncommit;` });
}

const env = [
  `NEXT_PUBLIC_SUPABASE_URL=https://${project}.supabase.co`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY=${publishable}`,
  `SUPABASE_SERVICE_ROLE_KEY=${secret}`,
  `STUDENT_QR_SECRET=${randomBytes(48).toString("hex")}`,
].join("\n");
await writeFile(new URL("../.env.local", import.meta.url), `${env}\n`, { flag: "wx", mode: 0o600 });
console.log("Database migrations applied. Public sign-ups are disabled and local connection settings are ready.");
