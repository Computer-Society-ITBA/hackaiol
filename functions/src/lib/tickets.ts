import {createHmac, timingSafeEqual} from "crypto";

// Ported from quantum-jam-csitba (functions/src/tickets.ts). The signing
// secret is shared with QuantumJam, so the scope and prefix differ: a
// QuantumJam QR never passes here, and a HackaIOL QR never passes there.
const SCOPE = "hackaiol-checkin";
const PREFIX = "HKI";

/**
 * Signs a sign-up ID so a QR cannot be forged for someone else.
 * @param {string} secret The server-side signing secret.
 * @param {string} id The sign-up document ID (the email).
 * @return {string} A short URL-safe signature.
 */
function sign(secret: string, id: string): string {
  return createHmac("sha256", secret)
    .update(`${SCOPE}.${id}`)
    .digest("base64url")
    .slice(0, 22);
}

/**
 * Builds the text encoded in a check-in QR.
 * @param {string} secret The server-side signing secret.
 * @param {string} id The sign-up document ID.
 * @return {string} HKI.<id>.<signature>
 */
export function makeTicketToken(secret: string, id: string): string {
  return `${PREFIX}.${id}.${sign(secret, id)}`;
}

/**
 * Verifies a scanned token.
 * @param {string} secret The server-side signing secret.
 * @param {string} token The scanned text.
 * @return {{id: string} | null} The sign-up it points to, or null if it
 *   is malformed or the signature is wrong.
 */
export function parseTicketToken(
  secret: string,
  token: string,
): {id: string} | null {
  // IDs are emails and contain dots, so the signature is the last part
  // and the ID is everything in between.
  const [prefix, ...rest] = token.trim().split(".");
  const signature = rest.pop();
  const id = rest.join(".");
  if (prefix !== PREFIX || !id || !signature) return null;
  const expected = Buffer.from(sign(secret, id));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return null;
  }
  return {id};
}
