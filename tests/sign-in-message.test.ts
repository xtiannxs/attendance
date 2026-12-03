import test from "node:test";
import assert from "node:assert/strict";
import { signInMessage } from "../src/lib/sign-in-message";

test("credential errors give appropriate student or email instructions without provider details", () => {
  for (const error of [
    { status: 401, message: "Account lookup failed for a specific user" },
    { code: "invalid_credentials", status: 400 },
  ]) {
    for (const identifier of ["Dela Cruz Juan", "OCI2-001"])
      assert.equal(
        signInMessage(error, identifier),
        "Check your student name or Student ID and password, then try again. If another student has the same name, use your Student ID.",
      );
    assert.equal(
      signInMessage(error, "admin@gmail.com"),
      "Check your account email and password, then try again.",
    );
  }
});

test("rate limits and restricted accounts have distinct next steps", () => {
  assert.equal(
    signInMessage({ status: 429 }, "OCI2-001"),
    "Too many sign-in attempts. Wait a moment before trying again.",
  );
  assert.equal(
    signInMessage({ status: 403 }, "admin@gmail.com"),
    "This account cannot access attendance. Contact the school office for help.",
  );
});

test("network, timeout and service errors never blame credentials or reveal raw errors", () => {
  for (const error of [
    { status: 503 },
    { status: 0 },
    new TypeError("fetch failed: internal host"),
    Object.assign(new Error("internal timeout"), { name: "TimeoutError" }),
    Object.assign(new Error("internal abort"), { name: "AbortError" }),
  ])
    assert.equal(
      signInMessage(error, "admin@gmail.com"),
      "School sign-in is temporarily unavailable. Check your connection and try again.",
    );
  for (const error of [
    null,
    undefined,
    "raw service exception",
    new Error("private provider details"),
  ])
    assert.equal(
      signInMessage(error, "OCI2-001"),
      "We couldn’t sign you in. Try again in a moment or contact the school office.",
    );
});
