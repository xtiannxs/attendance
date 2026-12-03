import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/request-origin";

export async function POST(request: NextRequest) {
  const respond = (body: object, status: number) =>
    NextResponse.json(body, {
      status,
      headers: { "Cache-Control": "no-store" },
    });
  if (!isSameOrigin(request))
    return respond({ error: "Request origin rejected." }, 403);
  const unavailable = () =>
    respond({ error: "School sign-in is temporarily unavailable." }, 503);
  const invalid = () =>
    respond(
      {
        error:
          "Check your name or Student ID and password. If students share your name, use your Student ID.",
      },
      401,
    );
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) return unavailable();
  try {
    const raw = await request.text();
    if (raw.length > 4096) return invalid();
    const { name, password } = JSON.parse(raw) ?? {};
    if (
      typeof name !== "string" ||
      typeof password !== "string" ||
      password.length > 100 ||
      !password
    )
      return invalid();
    const username = name
      .replaceAll(",", " ")
      .trim()
      .replace(/\s+/gu, " ")
      .toLowerCase();
    if (!username || username.length > 100) return invalid();
    const options = {
      auth: { persistSession: false, autoRefreshToken: false },
    };
    const lookup = await createClient(url, service, options).rpc(
      "student_sign_in_email",
      { p_name: username },
    );
    if (lookup.error) return unavailable();
    // Send unknown or ambiguous names through the same provider password check.
    const email =
      typeof lookup.data === "string" && lookup.data
        ? lookup.data
        : "unassigned@attendance.invalid";
    const result = await createClient(
      url,
      anon,
      options,
    ).auth.signInWithPassword({ email, password });
    if (result.error?.status === 429)
      return respond(
        { error: "Too many sign-in attempts. Wait a moment and try again." },
        429,
      );
    if (
      result.error &&
      (result.error.status === 0 || (result.error.status ?? 0) >= 500)
    )
      return unavailable();
    if (!lookup.data || result.error || !result.data.session) return invalid();
    const { access_token, refresh_token } = result.data.session;
    return respond({ access_token, refresh_token }, 200);
  } catch (error) {
    return error instanceof SyntaxError ? invalid() : unavailable();
  }
}
