import QRCode from "qrcode";
import {
  FieldValue,
  Timestamp,
  type DocumentData,
} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";

import {db} from "./admin";
import {sendQrEmail, type AcceptanceTeam} from "./lib/email";
import {ACCEPTED_STATUS, qrBlock, surelyNotSent, type QrBlock} from
  "./lib/qrPolicy";
import {makeTicketToken, parseTicketToken} from "./lib/tickets";

// Ported from quantum-jam-csitba (functions/src/competitionQr.ts).

export type CheckInResult =
  | {result: "ok"; name: string; team: string}
  | {result: "already"; name: string; team: string; checkedInAt: string}
  | {result: "notAccepted"; name: string; team: string}
  | {result: "invalid"};

export type QrResult =
  | {result: "sent"}
  | {result: "notFound"}
  | {result: QrBlock};

/**
 * Reads a team's display name, falling back to its code.
 * @param {unknown} teamId The sign-up's teamId.
 * @return {Promise<string>} The name, or "" with no team.
 */
async function teamName(teamId: unknown): Promise<string> {
  if (typeof teamId !== "string" || !teamId) return "";
  const snap = await db.collection("teams").doc(teamId).get();
  const name = snap.get("name");
  return typeof name === "string" && name.trim() ? name : teamId;
}

/**
 * Builds the team block of the QR email: the team's name and the other
 * accepted members, so nobody is introduced to a teammate who was not
 * accepted.
 * @param {string} selfEmail The recipient, left out of the list.
 * @param {string} teamId The recipient's team.
 * @return {Promise<AcceptanceTeam>} The team block.
 */
async function loadTeam(
  selfEmail: string,
  teamId: string,
): Promise<AcceptanceTeam> {
  const [name, members] = await Promise.all([
    teamName(teamId),
    db.collection("signups").where("teamId", "==", teamId).get(),
  ]);
  const teammates = members.docs
    .filter((doc) =>
      doc.id !== selfEmail && doc.get("status") === ACCEPTED_STATUS)
    .map((doc) => ({name: String(doc.get("name") ?? ""), email: doc.id}))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  return {name, teammates};
}

/**
 * Checks someone in from a scanned QR by stamping checkedInAt on their
 * sign-up. Someone moved off accepted keeps a validly signed QR, so the
 * status is checked again at the door.
 * @param {string} secret The QR signing secret.
 * @param {string} token The scanned text.
 * @return {Promise<CheckInResult>} The outcome to show at the door.
 */
export async function checkInByToken(
  secret: string,
  token: string,
): Promise<CheckInResult> {
  const parsed = parseTicketToken(secret, token);
  if (!parsed) return {result: "invalid"};

  const ref = db.collection("signups").doc(parsed.id);
  const outcome = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const data = snap.data() ?? {};
    const name = String(data.name ?? parsed.id);
    if (data.status !== ACCEPTED_STATUS) {
      return {result: "notAccepted" as const, name, teamId: data.teamId};
    }
    if (data.checkedInAt instanceof Timestamp) {
      return {
        result: "already" as const,
        name,
        teamId: data.teamId,
        checkedInAt: data.checkedInAt.toDate().toISOString(),
      };
    }
    tx.update(ref, {checkedInAt: Timestamp.now()});
    return {result: "ok" as const, name, teamId: data.teamId};
  });
  if (!outcome) return {result: "invalid"};

  // Read after the transaction: a failed lookup must not undo a check-in.
  const team = await teamName(outcome.teamId).catch(() => "");
  const {name} = outcome;
  if (outcome.result === "already") {
    return {result: "already", name, team, checkedInAt: outcome.checkedInAt};
  }
  return {result: outcome.result, name, team};
}

/**
 * Emails an accepted participant their check-in QR, at most once unless
 * an admin explicitly resends it.
 *
 * The sign-up is claimed in a transaction before anything is sent, so two
 * admins (or a bulk run and a click) can never both send it. The claim is
 * only released when the send surely failed. If the outcome is unknown it
 * stays, and the sign-up is skipped until an admin resends it on purpose.
 * @param {string} secret The QR signing secret.
 * @param {string} email The sign-up document ID.
 * @param {boolean} resend Send again even if it was sent before.
 * @return {Promise<QrResult>} What happened.
 */
export async function sendQr(
  secret: string,
  email: string,
  resend = false,
): Promise<QrResult> {
  const ref = db.collection("signups").doc(email);
  const claimedAt = Timestamp.now();
  const claim = await db.runTransaction<
    {block: QrResult} | {data: DocumentData}
  >(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return {block: {result: "notFound"}};
    const data = snap.data() ?? {};
    const block = qrBlock(data, resend);
    if (block) return {block: {result: block}};
    tx.update(ref, {qrClaimedAt: claimedAt});
    return {data};
  });
  if ("block" in claim) return claim.block;
  const data = claim.data;

  // Only releases this run's own claim, never one a later resend made.
  const release = () => db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.get("qrClaimedAt");
    if (current instanceof Timestamp && current.isEqual(claimedAt)) {
      tx.update(ref, {qrClaimedAt: FieldValue.delete()});
    }
  });

  let team: AcceptanceTeam;
  let png: Buffer;
  try {
    team = await loadTeam(email, data.teamId);
    png = await QRCode.toBuffer(makeTicketToken(secret, email), {
      width: 480,
      margin: 2,
      errorCorrectionLevel: "M",
    });
  } catch (err) {
    await release();
    throw err;
  }

  try {
    await sendQrEmail(email, String(data.name ?? ""), team, png);
  } catch (err) {
    if (surelyNotSent(err)) await release();
    throw err;
  }

  // The email is out. If recording that fails, the claim still blocks a
  // second automatic send.
  try {
    await ref.update({
      qrSentAt: Timestamp.now(),
      qrClaimedAt: FieldValue.delete(),
    });
  } catch (err) {
    logger.error("QR sent but not recorded", {email, err});
  }
  return {result: "sent"};
}
