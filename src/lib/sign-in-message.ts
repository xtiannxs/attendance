export function signInMessage(error: unknown, identifier: string) {
  const details =
    error && typeof error === "object"
      ? (error as { status?: unknown; code?: unknown })
      : {};
  if (details.status === 429)
    return "Too many sign-in attempts. Wait a moment before trying again.";
  if (details.status === 403)
    return "This account cannot access attendance. Contact the school office for help.";
  if (
    details.status === 0 ||
    (typeof details.status === "number" && details.status >= 500) ||
    error instanceof TypeError ||
    (error instanceof Error &&
      ["AbortError", "TimeoutError"].includes(error.name))
  )
    return "School sign-in is temporarily unavailable. Check your connection and try again.";
  if (details.status === 401 || details.code === "invalid_credentials")
    return identifier.includes("@")
      ? "Check your account email and password, then try again."
      : "Check your student name or Student ID and password, then try again. If another student has the same name, use your Student ID.";
  return "We couldn’t sign you in. Try again in a moment or contact the school office.";
}
