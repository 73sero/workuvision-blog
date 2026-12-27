// Netlify Function: Newsletter-Anmeldung, Schritt 1 von 2 (Double-Opt-In).
//
// Nimmt die E-Mail vom Formular entgegen, erzeugt ein signiertes
// Bestätigungs-Token und verschickt über Brevo (transaktional) eine
// Bestätigungsmail mit Aktivierungslink auf die confirm-Funktion.
// Erst nach Klick wird die Adresse der Liste hinzugefügt (siehe confirm.js).
//
// Wir nutzen bewusst den transaktionalen Versand statt Brevos
// doubleOptinConfirmation-Endpoint, weil letzterer in diesem Konto
// "ok" meldet, ohne tatsächlich zu versenden.
//
// Benötigte Environment-Variablen (Netlify → Environment variables):
//   BREVO_API_KEY            – API-Schlüssel aus Brevo
//   NEWSLETTER_SECRET        – Zufalls-Secret zum Signieren der Tokens
//   NEWSLETTER_SENDER_EMAIL  – Absenderadresse (in Brevo bestätigt). Pflicht:
//                              ohne sie wird nichts versendet.
// Optional:
//   NEWSLETTER_SENDER_NAME   – Absendername (Standard: Workuvision)
//   NEWSLETTER_REPLYTO       – Antwortadresse (Standard: Kontaktadresse der Seite)

const crypto = require("crypto");

const SITE = "https://workuvision.de";
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 3; // 3 Tage gültig
const MAX_BODY_BYTES = 1024; // eine Anmeldung ist wenige hundert Bytes groß
// Bewusst strenger als die Browser-Prüfung: genau eine Adresse, keine
// Leerzeichen, Trenn- oder Sonderzeichen, mit denen sich mehrere Empfänger
// oder Kopfzeilen einschleusen ließen.
const EMAIL_RE = /^[a-z0-9._%+-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,24}$/;

// Erlaubte Herkunft der Anfrage: die Seite selbst und die Vorschau-Adressen
// dieses Netlify-Projekts. Die Vorschauen stehen als festes Muster hier, weil
// URL/DEPLOY_URL/DEPLOY_PRIME_URL die Funktion zur Laufzeit nicht zuverlässig
// erreichen: Vorschau eines Pull Requests (deploy-preview-<Nr>--…) und die
// Adresse eines einzelnen Deploys (<24 Hex-Zeichen>--…).
const VORSCHAU_RE = /^https:\/\/(?:deploy-preview-[0-9]{1,6}|[0-9a-f]{24})--workuvision\.netlify\.app$/;
function allowedOrigin(origin) {
  const herkunft = String(origin).replace(/\/+$/, "");
  const allowed = [SITE, process.env.URL, process.env.DEPLOY_URL, process.env.DEPLOY_PRIME_URL]
    .filter(Boolean)
    .map((u) => u.replace(/\/+$/, ""));
  return allowed.includes(herkunft) || VORSCHAU_RE.test(herkunft);
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return resp(405, { error: "Method not allowed" });
  }

  // Einfache Bremse gegen Massenanmeldungen von fremden Seiten und Skripten:
  // Browser schicken bei POST immer einen Origin-Header. Fehlt er oder passt
  // er nicht zur Seite, wird abgelehnt. (Kein Ersatz für ein Rate-Limit, aber ohne neuen Dienst.)
  const headers = event.headers || {};
  const origin = headers.origin || headers.Origin;
  if (!origin || !allowedOrigin(origin)) {
    return resp(403, { error: "Anfrage nicht erlaubt." });
  }
  const contentType = String(headers["content-type"] || headers["Content-Type"] || "");
  if (!/^application\/json\b/i.test(contentType)) {
    return resp(415, { error: "Ungültige Anfrage." });
  }
  if (Buffer.byteLength(event.body || "", "utf8") > MAX_BODY_BYTES) {
    return resp(413, { error: "Ungültige Anfrage." });
  }

  let data;
  try {
    data = JSON.parse(event.body || "{}");
  } catch {
    return resp(400, { error: "Ungültige Anfrage." });
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return resp(400, { error: "Ungültige Anfrage." });
  }

  // Honeypot: von Bots ausgefülltes Feld → wir tun so, als sei alles ok.
  if (data.company) {
    return resp(200, { ok: true });
  }

  // Pflichtfelder: Adresse als Text und die angehakte Einwilligung.
  if (typeof data.email !== "string" || data.consent !== true) {
    return resp(400, { error: "Bitte E-Mail-Adresse angeben und die Einwilligung bestätigen." });
  }
  const email = data.email.trim().toLowerCase();
  if (email.length > 254 || email.includes("..") || !EMAIL_RE.test(email)) {
    return resp(400, { error: "Bitte eine gültige E-Mail-Adresse angeben." });
  }

  const apiKey = process.env.BREVO_API_KEY;
  const secret = process.env.NEWSLETTER_SECRET;
  if (!apiKey || !secret) {
    console.error("Konfiguration unvollständig (BREVO_API_KEY/NEWSLETTER_SECRET fehlen).");
    return resp(500, { error: "Newsletter ist noch nicht konfiguriert." });
  }

  // Kein Ersatzwert im Quelltext: Ohne gesetzten Absender wird nicht versendet.
  const senderEmail = String(process.env.NEWSLETTER_SENDER_EMAIL || "").trim();
  if (!senderEmail) {
    console.error("Konfiguration unvollständig (NEWSLETTER_SENDER_EMAIL fehlt).");
    return resp(500, { error: "Newsletter ist noch nicht konfiguriert." });
  }
  const senderName = process.env.NEWSLETTER_SENDER_NAME || "Workuvision";
  // Absenderdomain hat kein Postfach → Antworten an die Kontaktadresse leiten.
  const replyToEmail = process.env.NEWSLETTER_REPLYTO || "workuvision@gmx.de";

  const token = makeToken(email, secret);
  const confirmUrl = `${SITE}/.netlify/functions/confirm?token=${encodeURIComponent(token)}`;

  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        replyTo: { name: senderName, email: replyToEmail },
        to: [{ email }],
        subject: "Bitte bestätige deine Newsletter-Anmeldung ⚽",
        htmlContent: confirmEmailHtml(confirmUrl),
        tags: ["newsletter-doi"],
      }),
    });

    if (r.status === 201 || r.status === 200) {
      return resp(200, { ok: true });
    }
    const body = await r.json().catch(() => ({}));
    console.error("Brevo-Versand fehlgeschlagen:", r.status, body);
    return resp(502, { error: "Bestätigungsmail konnte nicht versendet werden." });
  } catch (e) {
    console.error("Brevo-Request fehlgeschlagen:", e);
    return resp(502, { error: "Dienst aktuell nicht erreichbar." });
  }
};

function makeToken(email, secret) {
  const payload = { e: email, x: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function confirmEmailHtml(url) {
  // Nur Systemschriften: Die Mail lädt nichts nach (früher zog ein @import
  // Oswald/Outfit/JetBrains Mono von Google Fonts, sobald jemand die Mail öffnete).
  const HEAD = "'Arial Narrow','Helvetica Neue',Helvetica,Arial,sans-serif";
  const BODY = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
  const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Courier New',monospace";
  return `<!DOCTYPE html>
<html lang="de" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<title>Newsletter bestätigen</title>
<style>
body{margin:0;padding:0;background:#060A10;}
a{text-decoration:none;}
</style>
</head>
<body style="margin:0;padding:0;background:#060A10;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#060A10;font-size:1px;line-height:1px;">Nur noch ein Klick und du bist dabei — bestätige deine Anmeldung zum Workuvision-Newsletter. Mia san Mia.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#060A10;">
<tr><td align="center" style="padding:0;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;margin:0 auto;">

  <tr><td style="background:#DC052D;padding:9px 16px;font-family:${MONO};font-size:10px;font-weight:700;letter-spacing:3px;color:#ffffff;text-transform:uppercase;text-align:center;">&#9670;&nbsp; FC Bayern &nbsp;&#9670;&nbsp; Taktik &nbsp;&#9670;&nbsp; Transfers &nbsp;&#9670;&nbsp; Spieltags-Takes &nbsp;&#9670;</td></tr>

  <tr><td align="center" style="padding:36px 24px 8px;font-family:${HEAD};">
    <span style="font-size:27px;font-weight:700;letter-spacing:6px;color:#F2F2F2;text-transform:uppercase;">WORKU<span style="color:#DC052D;">VISION</span></span>
  </td></tr>

  <tr><td style="padding:20px 18px 12px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#0E192A;border:1px solid rgba(255,255,255,0.07);border-radius:10px;">
      <tr><td style="padding:44px 40px;">
        <div style="font-family:${MONO};font-size:10px;font-weight:700;letter-spacing:3px;color:#DC052D;text-transform:uppercase;margin-bottom:18px;">Newsletter &middot; Bestätigung</div>
        <div style="font-family:${HEAD};font-size:38px;line-height:1.04;color:#F2F2F2;text-transform:uppercase;letter-spacing:1px;font-weight:700;">Nur noch<br>ein Klick</div>
        <div style="width:54px;height:3px;background:#DC052D;margin:18px 0 26px;font-size:0;line-height:0;">&nbsp;</div>
        <p style="margin:0 0 32px;font-family:${BODY};font-size:15px;line-height:1.75;color:#C7D2DE;font-weight:300;">Schön, dass du dabei sein willst! Bestätige jetzt deine E-Mail-Adresse — dann bekommst du Bayern-Taktik, Transfer-Gerüchte und Spieltags-Takes direkt ins Postfach. Ehrlich, ohne Clickbait.</p>

        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 30px;">
          <tr><td align="center" style="background:#DC052D;border-radius:4px;box-shadow:0 8px 22px rgba(220,5,45,0.38);">
            <a href="${url}" target="_blank" style="display:inline-block;padding:17px 42px;font-family:${MONO};font-size:13px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#FFFFFF;text-decoration:none;">Anmeldung bestätigen &rarr;</a>
          </td></tr>
        </table>

        <p style="margin:0 0 6px;font-family:${BODY};font-size:12px;line-height:1.6;color:#7d8ea1;">Button geht nicht? Kopiere diesen Link in deinen Browser:</p>
        <p style="margin:0 0 28px;font-family:${BODY};font-size:12px;line-height:1.5;word-break:break-all;"><a href="${url}" style="color:#9BAEC1;text-decoration:underline;">${url}</a></p>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid rgba(255,255,255,0.07);padding-top:22px;">
          <p style="margin:0;font-family:${BODY};font-size:12px;line-height:1.65;color:#7d8ea1;">Du hast dich nicht angemeldet? Dann ignoriere diese E-Mail einfach — ohne Bestätigung wird deine Adresse <strong style="color:#9BAEC1;">nicht</strong> gespeichert und du bekommst keine weiteren Mails.</p>
        </td></tr></table>
      </td></tr>
    </table>
  </td></tr>

  <tr><td align="center" style="padding:14px 24px 40px;">
    <div style="font-family:${MONO};font-size:11px;font-weight:700;letter-spacing:5px;color:#46535f;text-transform:uppercase;margin-bottom:16px;">&#9670; Mia san Mia &#9670;</div>
    <div style="font-family:${BODY};font-size:11px;line-height:1.8;color:#5d6b7c;">
      Workuvision &middot; Abdel Worku &middot; Hansaallee 139a &middot; 60320 Frankfurt am Main<br>
      <a href="${SITE}/impressum.html" style="color:#9BAEC1;">Impressum</a> &nbsp;&middot;&nbsp;
      <a href="${SITE}/datenschutz.html" style="color:#9BAEC1;">Datenschutz</a> &nbsp;&middot;&nbsp;
      <a href="https://www.tiktok.com/@workuvision" style="color:#9BAEC1;">TikTok</a> &nbsp;&middot;&nbsp;
      <a href="https://www.instagram.com/workuvision" style="color:#9BAEC1;">Instagram</a>
    </div>
  </td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
}

function resp(statusCode, obj) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": SITE,
    },
    body: JSON.stringify(obj),
  };
}
