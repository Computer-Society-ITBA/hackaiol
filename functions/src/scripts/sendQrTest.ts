// Sends a sample check-in QR email (made up team) to any address, to see
// how it looks. The QR is signed with a throwaway secret, so it does not
// pass at the door. Touches no Firestore data.
//
//   npm run send-qr-test -- --to=a@x.com --name=Clara
//
// Needs the Gmail app password in the GMAIL_APP_PASSWORD env var
// (firebase functions:secrets:access GMAIL_APP_PASSWORD).

import {randomBytes} from "crypto";
import QRCode from "qrcode";

import {sendQrEmail} from "../lib/email";
import {makeTicketToken} from "../lib/tickets";

/**
 * Reads a --key=value flag.
 * @param {string} key Flag name.
 * @return {string} Its value, or "".
 */
function flag(key: string): string {
  const prefix = `--${key}=`;
  return (process.argv.find((a) => a.startsWith(prefix)) ?? "")
    .slice(prefix.length).trim();
}

/**
 * Sends the sample to every --to address.
 * @return {Promise<void>} Resolves when done.
 */
async function main(): Promise<void> {
  const to = flag("to").split(",").map((e) => e.trim()).filter(Boolean);
  if (!to.length) throw new Error("Falta --to=mail@ejemplo.com");
  if (!process.env.GMAIL_APP_PASSWORD) {
    throw new Error("Falta la variable de entorno GMAIL_APP_PASSWORD.");
  }
  const secret = randomBytes(16).toString("hex");
  for (const email of to) {
    const png = await QRCode.toBuffer(makeTicketToken(secret, email), {
      width: 480,
      margin: 2,
      errorCorrectionLevel: "M",
    });
    await sendQrEmail(email, flag("name") || "Martina", {
      name: "Los Bulls",
      teammates: [
        {name: "Sofía Gómez", email: "sofia.gomez@ejemplo.com"},
        {name: "Tomás Pérez", email: "tomas.perez@ejemplo.com"},
      ],
    }, png);
    console.log(`Prueba enviada a ${email}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
