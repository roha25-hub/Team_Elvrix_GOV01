/**
 * CivicResolve mail relay: sends sign-in codes from this Gmail account.
 * Needed when the backend's host blocks email ports (Render's free plan does).
 *
 * Setup (once, signed in to the Gmail account that should send the codes):
 *   1. script.google.com -> New project -> paste this file.
 *   2. Replace PASTE_SECRET_HERE with the MAIL_RELAY_SECRET value (same as the backend's).
 *   3. Deploy -> New deployment -> type "Web app" -> Execute as: Me, Who has access: Anyone
 *      -> Deploy -> allow the permissions -> copy the Web app URL.
 *   4. Set MAIL_RELAY_URL to that URL on the backend.
 * Gmail's free daily limit applies (about 100 recipients per day).
 */
const SECRET = 'PASTE_SECRET_HERE';

function doPost(e) {
  let data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply(false);
  }
  const validTo = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(data.to || ''));
  if (data.secret !== SECRET || !validTo) return reply(false);
  MailApp.sendEmail({
    to: data.to,
    subject: String(data.subject || '').slice(0, 120),
    body: String(data.text || ''),
    htmlBody: String(data.html || ''),
    name: 'CivicResolve',
  });
  return reply(true);
}

function reply(ok) {
  return ContentService.createTextOutput(JSON.stringify({ ok: ok })).setMimeType(ContentService.MimeType.JSON);
}
