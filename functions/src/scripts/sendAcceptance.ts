// Sends the acceptance email to every signup with status "accepted" that
// hasn't received it yet. Runs locally, not deployed as a function:
//
//   npm run send-acceptance                  lists who would get it
//   npm run send-acceptance -- --send        sends it for real
//   npm run send-acceptance -- --send --only=ana@mail.com   just one
//   npm run send-acceptance -- --test=a@x.com,b@y.com   sample to anyone
//
// Reads Firestore with your gcloud application default credentials.
// Sending needs the Gmail app password in the GMAIL_APP_PASSWORD env var
// (firebase functions:secrets:access GMAIL_APP_PASSWORD).
//
// Each sent email stamps acceptanceEmailSentAt on the signup, so running
// it again only reaches people accepted after the last run.

import {initializeApp} from "firebase-admin/app";
import {getFirestore, Timestamp} from "firebase-admin/firestore";

import {sendAcceptanceEmail, type AcceptanceTeam} from "../lib/email";

const PROJECT_ID = "webpage-36e40";
const DATABASE_ID = "hackaiol";
// Gmail throttles bursts, so space the sends out a little.
const DELAY_MS = 1500;

const db = getFirestore(initializeApp({projectId: PROJECT_ID}), DATABASE_ID);

type Signup = {
  email: string;
  name: string;
  teamId: string;
  status: string;
  acceptanceEmailSentAt?: Timestamp;
};

type Recipient = {
  email: string;
  name: string;
  team: AcceptanceTeam;
  /** Team members left out of the email because they aren't accepted. */
  notAccepted: string[];
};

/**
 * Builds the list of accepted signups that still need the email, each
 * with their team and the accepted teammates.
 * @param {string} only When set, keep only this email.
 * @return {Promise<Recipient[]>} Recipients, sorted by team.
 */
async function loadRecipients(only: string): Promise<Recipient[]> {
  const signups = new Map<string, Signup>();
  (await db.collection("signups").get()).forEach((doc) => {
    signups.set(doc.id, doc.data() as Signup);
  });
  const teams = new Map<string, {name: string; memberEmails: string[]}>();
  (await db.collection("teams").get()).forEach((doc) => {
    const data = doc.data();
    teams.set(doc.id, {
      name: (data.name as string | undefined) ?? doc.id,
      memberEmails: (data.memberEmails as string[] | undefined) ?? [],
    });
  });

  const recipients: Recipient[] = [];
  for (const [email, signup] of signups) {
    if (signup.status !== "accepted" || signup.acceptanceEmailSentAt) continue;
    if (only && email !== only) continue;
    const team = teams.get(signup.teamId);
    const others = (team?.memberEmails ?? []).filter((e) => e !== email);
    const accepted = others.filter(
      (e) => signups.get(e)?.status === "accepted",
    );
    recipients.push({
      email,
      name: signup.name,
      team: {
        name: team?.name ?? signup.teamId,
        teammates: accepted.map((e) => ({
          name: signups.get(e)?.name ?? "",
          email: e,
        })),
      },
      notAccepted: others
        .filter((e) => !accepted.includes(e))
        .map((e) => `${signups.get(e)?.name ?? e} (${
          signups.get(e)?.status ?? "sin inscripción"})`),
    });
  }
  return recipients.sort((a, b) =>
    a.team.name.localeCompare(b.team.name) || a.name.localeCompare(b.name));
}

/**
 * Lists or sends, depending on the flags.
 * @return {Promise<void>} Resolves when done.
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const send = args.includes("--send");
  const only = (args.find((a) => a.startsWith("--only="))
    ?.slice("--only=".length) ?? "").trim().toLowerCase();

  // --test=a@x.com,b@y.com sends a sample email (made up name and team) to
  // any address, without touching Firestore.
  const test = (args.find((a) => a.startsWith("--test="))
    ?.slice("--test=".length) ?? "").split(",")
    .map((e) => e.trim()).filter(Boolean);
  if (test.length) {
    if (!process.env.GMAIL_APP_PASSWORD) {
      throw new Error("Falta la variable de entorno GMAIL_APP_PASSWORD.");
    }
    for (const email of test) {
      await sendAcceptanceEmail(email, "Martina", {
        name: "Los Bulls",
        teammates: [
          {name: "Tomás Pérez", email: "tomas.perez@ejemplo.com"},
          {name: "Sofía Gómez", email: "sofia.gomez@ejemplo.com"},
        ],
      });
      console.log(`Prueba enviada a ${email}`);
    }
    return;
  }

  const recipients = await loadRecipients(only);
  for (const r of recipients) {
    const mates = r.team.teammates.map((m) => m.name).join(", ") ||
      "nadie más aceptado";
    const warn = r.notAccepted.length ?
      `  [no se muestra: ${r.notAccepted.join(", ")}]` : "";
    console.log(`${r.team.name} | ${r.name} <${r.email}> | con: ${mates}` +
      warn);
  }
  console.log(`\n${recipients.length} destinatarios.`);
  if (!send) {
    console.log("Modo prueba, no se mandó nada. Usá --send para enviar.");
    return;
  }
  if (!process.env.GMAIL_APP_PASSWORD) {
    throw new Error("Falta la variable de entorno GMAIL_APP_PASSWORD.");
  }

  let sent = 0;
  for (const r of recipients) {
    try {
      await sendAcceptanceEmail(r.email, r.name, r.team);
      await db.collection("signups").doc(r.email)
        .update({acceptanceEmailSentAt: Timestamp.now()});
      sent++;
      console.log(`Enviado a ${r.email}`);
    } catch (err) {
      console.error(`Falló ${r.email}:`, err);
    }
    await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
  }
  console.log(`\nEnviados ${sent} de ${recipients.length}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
