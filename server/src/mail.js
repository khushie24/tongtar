import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

export const hashToken = t => crypto.createHash('sha256').update(t).digest('hex');
export const newToken = () => crypto.randomBytes(32).toString('hex');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ampm = t => { const h = Number(t.slice(0, 2)); return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? 'AM' : 'PM'}`; };

export const describe = (trip, vehicle) => [
  ['Date', trip.date], ['Time', `${ampm(trip.start)} to ${ampm(trip.end)}`], ['Vehicle', vehicle],
  ['Pickup', trip.pickup], ['Drop-off', trip.dropoff], ['Notes', trip.notes]
].filter(([, v]) => v);

/** Returns why no confirmation email can be sent, or null. */
export function emailBlocker(trip, driver) {
  if (trip.status === 'cancelled') return 'The trip is cancelled';
  if (!driver) return 'No driver assigned';
  if (!trip.vehicle) return 'Add a vehicle first';
  if (!driver.email) return `${driver.name} has no email address`;
  return null;
}

export async function sendTripEmail({ trip, driver, vehicle, token }) {
  const base = (process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '');
  const link = `${base}/respond/${token}`;
  const message = {
    to: driver.email,
    subject: `Please confirm your trip on ${trip.date} at ${ampm(trip.start)}`,
    text: [`Hello ${driver.name},`, '', ...describe(trip, vehicle).map(([k, v]) => `${k}: ${v}`), '',
      'Open this link and press Confirm:', link, '', 'Tong Tar iScheduler'].join('\n')
  };

  // Mailjet sends over HTTPS, which works on hosts that block SMTP ports.
  if (process.env.MAILJET_API_KEY && process.env.MAILJET_SECRET_KEY) {
    const auth = Buffer.from(`${process.env.MAILJET_API_KEY}:${process.env.MAILJET_SECRET_KEY}`).toString('base64');
    const r = await fetch('https://api.mailjet.com/v3.1/send', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Basic ${auth}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        Messages: [{
          From: { Email: process.env.MAIL_FROM, Name: 'Tong Tar iScheduler' },
          To: [{ Email: message.to, Name: driver.name }],
          Subject: message.subject,
          TextPart: message.text
        }]
      })
    });
    const data = await r.json().catch(() => ({}));
    const msg = data.Messages?.[0];
    if (!r.ok || msg?.Status === 'error') {
      const reason = msg?.Errors?.[0]?.ErrorMessage ?? data.ErrorMessage ?? 'send failed';
      throw new Error(`Mailjet ${r.status}: ${reason}`);
    }
    return 'sent';
  }

  if (!process.env.SMTP_HOST) {
    console.log(`\n--- Email NOT sent (SMTP not set up) ---\nTo: ${message.to}\n${message.text}\n`);
    return 'logged';
  }
  const port = Number(process.env.SMTP_PORT || 587);
  await nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } })
    .sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, ...message });
  return 'sent';
}

/** The page the driver sees. Opening it changes nothing; only the button does. */
export function page(message, rows = [], canConfirm = false) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Trip confirmation</title>
<body style="font:16px system-ui;background:#f3faf5;color:#17291f;margin:0;padding:16px">
<main style="max-width:420px;margin:6vh auto;background:#fff;padding:24px;border-top:6px solid #178a4c;border-radius:12px">
<h1 style="font-size:20px;color:#0b4a2a">${esc(message)}</h1>
${rows.map(([k, v]) => `<p><b>${esc(k)}:</b> ${esc(v)}</p>`).join('')}
${canConfirm ? '<form method="post"><button style="width:100%;padding:14px;font-size:16px;background:#178a4c;color:#fff;border:0;border-radius:8px">Confirm trip</button></form>' : ''}
</main>`;
}