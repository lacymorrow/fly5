/**
 * Contact-form abuse mitigation (LAC-6012, ported from shipkit LAC-5730).
 *
 * Invisible on purpose: a honeypot field, two content rules and a per-IP rate
 * limit. No captcha, because a challenge on a lead form costs real leads.
 *
 * Only the honeypot lies to the submitter (fake success), since no human can
 * trip it. Every other rule says what to change, because a human can.
 */

export const HONEYPOT_FIELD = 'website';

export type AbuseVerdict =
  | { action: 'allow' }
  | { action: 'drop'; reason: 'honeypot' }
  | { action: 'reject'; reason: 'no_letters' | 'link_spam'; message: string };

// An absolute URL or a www host. A bare "example.com" does not count.
const URL_PATTERN = /(?:https?:\/\/|\bwww\.[a-z0-9-]+\.[a-z]{2,})/gi;
const BBCODE_LINK_PATTERN = /\[\/?(?:url|link)\b[^\]]*\]/i;
const MAX_LINKS_IN_MESSAGE = 3;
// Built at runtime: this project targets es5, so a literal /u flag fails typecheck.
const HAS_LETTER = new RegExp('\\p{L}', 'u');

const countUrls = (value: string): number => (value.match(URL_PATTERN) ?? []).length;

export const assessSubmission = (body: Record<string, unknown>): AbuseVerdict => {
  const honeypot = body[HONEYPOT_FIELD];
  if (typeof honeypot === 'string' && honeypot.trim().length > 0) {
    return { action: 'drop', reason: 'honeypot' };
  }

  const name = typeof body.name === 'string' ? body.name : '';
  const message = typeof body.message === 'string' ? body.message : '';

  if (!HAS_LETTER.test(message)) {
    return {
      action: 'reject',
      reason: 'no_letters',
      message: 'Could you add a little more detail about what you need?',
    };
  }

  if (
    countUrls(name) > 0 ||
    countUrls(message) >= MAX_LINKS_IN_MESSAGE ||
    BBCODE_LINK_PATTERN.test(message)
  ) {
    return {
      action: 'reject',
      reason: 'link_spam',
      message: "This form can't take that many links. Tell us in words and we'll follow up.",
    };
  }

  return { action: 'allow' };
};

// Five an hour per IP: well above any person, well below a bot worth stopping.
// In memory, so it is per serverless instance. Best effort, not a guarantee.
export const RATE_LIMIT = { requests: 5, windowMs: 60 * 60 * 1000 } as const;

const recentHits = new Map<string, number[]>();
let checks = 0;

export const allowRequest = (ip: string, now = Date.now()): boolean => {
  if (++checks % 100 === 0) {
    recentHits.forEach((hits: number[], key: string) => {
      if (hits.every((at: number) => now - at >= RATE_LIMIT.windowMs)) recentHits.delete(key);
    });
  }
  const live = (recentHits.get(ip) ?? []).filter((at) => now - at < RATE_LIMIT.windowMs);
  if (live.length >= RATE_LIMIT.requests) {
    recentHits.set(ip, live);
    return false;
  }
  live.push(now);
  recentHits.set(ip, live);
  return true;
};

export const clientIp = (forwarded: string | string[] | undefined, fallback?: string): string => {
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || fallback || 'unknown';
};

export const _resetRateLimitForTests = (): void => recentHits.clear();
