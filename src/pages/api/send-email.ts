import type { NextApiRequest, NextApiResponse } from 'next';

import { clientIp } from '../../utils/client-ip';
import { sendViaMailService } from '../../utils/mail-service';

/**
 * Contact form submission (LAC-9922).
 *
 * All of the sending, the honeypot, the content rules, the per-visitor rate limit and the test
 * sentinel live in the shared mail service (mail.lacy.sh). This route's whole job is to collect
 * the three things only a site server can know (the visitor's IP, the dwell time the browser
 * measured, and the hidden field's value), forward them, and show the visitor whatever comes back.
 *
 * It does not interpret the verdict. A honeypot trip comes back as a plain success because the
 * service lies to bots on purpose; a content rejection comes back with a sentence the visitor can
 * act on.
 */

export const SUCCESS_MESSAGE = 'Your message was sent, thanks for reaching out!';

/** Where the service reply-to's when the visitor gave a phone number and no email. */
export const NOREPLY_EMAIL = 'noreply@fly5.live';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const name = text(body.name);
  const email = text(body.email);
  const tel = text(body.tel);
  const message = text(body.message);

  if (!name) {
    return res.status(422).json({ error: 'Please provide your name' });
  }
  if (!email && !tel) {
    return res.status(422).json({ error: 'Please provide an email or phone number' });
  }
  if (!message) {
    return res.status(422).json({ error: 'Tell us something, like "I want to know more"' });
  }

  // The service reply-to's the visitor, so it requires a valid address. A visitor who left only
  // a phone number has always been delivered; reply-to our noreply and keep what they gave us in
  // the body, where a person reading the mail will see it.
  const hasEmail = EMAIL_PATTERN.test(email);
  const extras = [
    !hasEmail && email ? `Contact info given: ${email}` : '',
    tel ? `Phone: ${tel}` : '',
  ].filter(Boolean);

  const rawTimeOnPage = Number(body.timeOnPageMs);

  const result = await sendViaMailService({
    name,
    email: hasEmail ? email : NOREPLY_EMAIL,
    message: extras.length ? [message, '', ...extras].join('\n') : message,
    honeypot: typeof body.website === 'string' ? body.website : '',
    timeOnPageMs: Number.isFinite(rawTimeOnPage) ? rawTimeOnPage : 0,
    ip: clientIp(req.headers['x-forwarded-for'], req.socket?.remoteAddress),
  });

  if (!result.ok) {
    // Already visitor-safe: mail-service maps by status and logs the raw service text itself.
    return res.status(502).json({ error: result.error });
  }
  return res.status(200).json({ message: SUCCESS_MESSAGE });
};

export default handler;
