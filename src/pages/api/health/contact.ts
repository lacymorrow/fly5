import type { NextApiRequest, NextApiResponse } from 'next';

import {
  MAIL_SECRET_ENV,
  MAIL_SERVICE_SITE_ID,
  MAIL_SERVICE_TIMEOUT_MS,
} from '../../../utils/mail-service';

/**
 * Contact-form health check (LAC-3573; rewritten for LAC-9922).
 *
 * This form no longer sends its own mail, so a missing or revoked RESEND_API_KEY here cannot take
 * it down any more. What can is a missing MAIL_SECRET, or the shared mail service being
 * unreachable. Those are what GET checks, without sending an email.
 *
 * Optionally gated by HEALTHCHECK_TOKEN: if set, callers must pass ?token=... or an
 * "x-healthcheck-token" header. If unset, GET is open (so monitoring keeps working even before
 * the token exists). POST is never open.
 */

const HONEYPOT_FIELD = 'website';

const mailServiceUrl = () => process.env.MAIL_SERVICE_URL ?? 'https://mail.lacy.sh';

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

const isAuthorized = (req: NextApiRequest): boolean => {
  const expected = process.env.HEALTHCHECK_TOKEN;
  if (!expected) return true;
  const header = req.headers['x-healthcheck-token'];
  const headerValue = Array.isArray(header) ? header[0] : header;
  const queryValue = Array.isArray(req.query.token) ? req.query.token[0] : req.query.token;
  return headerValue === expected || queryValue === expected;
};

/** Presence only: proving it is the right secret would mean a real send; POST's dry run does that. */
const checkSecret = (): Check => ({
  name: 'mail_secret',
  ok: Boolean(process.env[MAIL_SECRET_ENV]),
  detail: process.env[MAIL_SECRET_ENV] ? 'set' : `${MAIL_SECRET_ENV} not set`,
});

const checkMailService = async (): Promise<Check> => {
  try {
    const response = await fetch(`${mailServiceUrl()}/api/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(MAIL_SERVICE_TIMEOUT_MS),
    });
    if (!response.ok) {
      return { name: 'mail_service', ok: false, detail: `mail service unhealthy (HTTP ${response.status})` };
    }
    return { name: 'mail_service', ok: true, detail: `reachable (${mailServiceUrl()})` };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { name: 'mail_service', ok: false, detail: `mail service unreachable: ${message}` };
  }
};

/** Returns the service's verdict string, or a reason it could not be read. */
const dryRun = async (payload: Record<string, unknown>): Promise<string> => {
  const secret = process.env[MAIL_SECRET_ENV];
  if (!secret) return `${MAIL_SECRET_ENV} not set`;
  try {
    const response = await fetch(`${mailServiceUrl()}/api/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ site: MAIL_SERVICE_SITE_ID, secret, ...payload }),
      cache: 'no-store',
      signal: AbortSignal.timeout(MAIL_SERVICE_TIMEOUT_MS),
    });
    const body = (await response.json().catch(() => null)) as { verdict?: string; error?: string } | null;
    if (!response.ok) return `HTTP ${response.status}: ${body?.error ?? 'unknown'}`;
    return body?.verdict ?? 'no verdict in response';
  } catch (err) {
    return `request failed: ${err instanceof Error ? err.message : String(err)}`;
  }
};

/**
 * Asks the mail service for its guard verdicts with `dryRun`, which reports the true answer
 * including the honeypot drop the live path hides behind a fake success. A dry run is fully
 * authenticated, so this also proves the secret is the right one.
 */
const handleAbuseProbe = async (req: NextApiRequest, res: NextApiResponse) => {
  if (!process.env.HEALTHCHECK_TOKEN || !isAuthorized(req)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  const base = {
    name: 'Health Probe',
    email: 'probe@example.com',
    timeOnPageMs: 60_000,
    ip: '203.0.113.1', // RFC 5737 documentation range, never a visitor.
    dryRun: true,
  };
  const enquiry = 'Do you have availability for a real estate shoot next month?';
  const cases = [
    { name: 'ordinary_enquiry_allowed', expect: 'allow', payload: { ...base, message: enquiry } },
    {
      name: 'honeypot_dropped',
      expect: 'honeypot',
      payload: { ...base, message: enquiry, honeypot: 'http://spam.example' },
    },
    { name: 'letterless_body_rejected', expect: 'no_letters', payload: { ...base, message: '5115115958' } },
  ];

  const checks: Check[] = [];
  for (const probe of cases) {
    const verdict = await dryRun(probe.payload);
    checks.push({
      name: probe.name,
      ok: verdict === probe.expect,
      detail: verdict === probe.expect ? verdict : `expected ${probe.expect}, got ${verdict}`,
    });
  }

  const ok = checks.every((c) => c.ok);
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  return res
    .status(ok ? 200 : 503)
    .json({ ok, honeypot_field: HONEYPOT_FIELD, site: MAIL_SERVICE_SITE_ID, checks });
};

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  if (req.method === 'POST') return handleAbuseProbe(req, res);
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  if (!isAuthorized(req)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  const checks: Check[] = [
    { name: 'site_id', ok: true, detail: MAIL_SERVICE_SITE_ID },
    checkSecret(),
    await checkMailService(),
  ];
  const ok = checks.every((c) => c.ok);
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  return res.status(ok ? 200 : 503).json({ ok, checks });
};

export default handler;
