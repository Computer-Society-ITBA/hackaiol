// Pure rules for who may receive the check-in QR, kept apart from
// Firestore and SMTP. Ported from quantum-jam-csitba
// (functions/src/competitionQrPolicy.ts).

// Must match SIGNUP_STATUSES in functions/src/backoffice.ts.
export const ACCEPTED_STATUS = "accepted";

export type QrBlock = "notAccepted" | "noTeam" | "alreadySent" | "inProgress";

/**
 * Decides whether a sign-up may be sent its QR right now. Only an exact
 * "accepted" status passes.
 *
 * Without resend, a sign-up that was already sent, or whose send was
 * claimed and never confirmed, is skipped: a send that may have gone out
 * is never repeated automatically. A resend is an explicit admin action
 * and skips only those two checks.
 * @param {Record<string, unknown>} data The sign-up document.
 * @param {boolean} resend Whether an admin asked to send it again.
 * @return {QrBlock | null} Why it is blocked, or null if it may go ahead.
 */
export function qrBlock(
  data: Record<string, unknown>,
  resend: boolean,
): QrBlock | null {
  if (data.status !== ACCEPTED_STATUS) return "notAccepted";
  if (typeof data.teamId !== "string" || data.teamId.trim() === "") {
    return "noTeam";
  }
  if (resend) return null;
  if (data.qrSentAt) return "alreadySent";
  if (data.qrClaimedAt) return "inProgress";
  return null;
}

/**
 * Tells whether a failed send certainly did not deliver the email, so its
 * claim can be released and the send retried. Only an explicit SMTP
 * rejection or a failure to resolve, secure or log in qualifies. A timeout
 * or a dropped connection mid-send may still have delivered it, so its
 * claim stays and an admin decides whether to resend.
 * @param {unknown} err The error the send threw.
 * @return {boolean} Whether the email surely was not sent.
 */
export function surelyNotSent(err: unknown): boolean {
  const e = (err ?? {}) as {responseCode?: unknown; code?: unknown};
  if (typeof e.responseCode === "number" && e.responseCode >= 400) {
    return true;
  }
  // ECONNECTION is left out on purpose: nodemailer also uses it for a
  // connection that drops after the message was handed over.
  return e.code === "EAUTH" || e.code === "EDNS" || e.code === "ETLS";
}
