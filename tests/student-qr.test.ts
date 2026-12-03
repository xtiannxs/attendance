import test from "node:test";
import assert from "node:assert/strict";
import { signStudentQr, verifyStudentQr } from "../src/lib/student-qr";

const secret = "x".repeat(64);
const credential = "16812302-6c54-45fe-b500-663d1e00a975";

test("a student QR is stable for printing and verifies its credential", () => {
  const qr = signStudentQr(credential, secret);
  assert.equal(qr, signStudentQr(credential, secret));
  assert.equal(verifyStudentQr(qr, secret), credential);
});

test("invalid and modified QR codes cannot be used", () => {
  const qr = signStudentQr(credential, secret);
  assert.equal(verifyStudentQr(qr + "x", secret), null);
  assert.equal(
    verifyStudentQr(qr.replace("16812302", "36812302"), secret),
    null,
  );
  assert.equal(verifyStudentQr(qr, "y".repeat(64)), null);
  assert.equal(verifyStudentQr("https://other.school", secret), null);
  assert.throws(() => signStudentQr(credential, "short"), /32 characters/);
});
