import { createHmac, timingSafeEqual } from "node:crypto";

const credentialPattern =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function sign(payload: string, secret: string) {
  if (secret.length < 32) {
    throw new Error("STUDENT_QR_SECRET must contain at least 32 characters.");
  }
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function signStudentQr(credentialId: string, secret: string) {
  const payload = `gw1.${credentialId}`;
  return `${payload}.${sign(payload, secret)}`;
}

export function verifyStudentQr(qr: string, secret: string): string | null {
  const [version, id, signature, ...rest] = qr.split(".");
  if (
    version !== "gw1" ||
    !credentialPattern.test(id ?? "") ||
    !/^[A-Za-z0-9_-]{43}$/.test(signature ?? "") ||
    rest.length
  )
    return null;
  const expected = sign(`${version}.${id}`, secret);
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    ? id
    : null;
}
