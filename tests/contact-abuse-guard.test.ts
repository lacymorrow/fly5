import { beforeEach, describe, expect, it } from 'vitest';

import {
  _resetRateLimitForTests,
  allowRequest,
  assessSubmission,
} from '../src/utils/contact-abuse-guard';

const enquiry = {
  name: 'Jordan Lee',
  email: 'jordan@example.com',
  message: 'Hi, do you have lessons open for next month? Also see www.fly5.live',
};

describe('assessSubmission', () => {
  it('allows an ordinary enquiry', () => {
    expect(assessSubmission(enquiry)).toEqual({ action: 'allow' });
  });
  it('allows a non-Latin message', () => {
    expect(assessSubmission({ ...enquiry, message: '你好，我想了解更多' }).action).toBe('allow');
  });
  it('drops a filled honeypot but not a whitespace one', () => {
    expect(assessSubmission({ ...enquiry, website: 'http://x.co' }).action).toBe('drop');
    expect(assessSubmission({ ...enquiry, website: '  ' }).action).toBe('allow');
  });
  it('rejects a body with no letters', () => {
    expect(assessSubmission({ ...enquiry, message: '5115115958' })).toMatchObject({
      action: 'reject',
      reason: 'no_letters',
    });
  });
  it('rejects link farms, bbcode and a url in the name', () => {
    const links = 'a https://a.co https://b.co https://c.co';
    expect(assessSubmission({ ...enquiry, message: links }).action).toBe('reject');
    expect(assessSubmission({ ...enquiry, message: '[url=x]hi[/url]' }).action).toBe('reject');
    expect(assessSubmission({ ...enquiry, name: 'https://spam.co' }).action).toBe('reject');
  });
});

describe('allowRequest', () => {
  beforeEach(_resetRateLimitForTests);
  it('allows five an hour per IP, then blocks, then recovers', () => {
    const t = 1_000_000;
    for (let i = 0; i < 5; i++) expect(allowRequest('1.1.1.1', t + i)).toBe(true);
    expect(allowRequest('1.1.1.1', t + 10)).toBe(false);
    expect(allowRequest('2.2.2.2', t + 10)).toBe(true);
    expect(allowRequest('1.1.1.1', t + 60 * 60 * 1000 + 10)).toBe(true);
  });
});

describe('health probe payloads (Lifeboard ABUSE_PROBES)', () => {
  it('bot rejects, honeypot drops, ordinary allows', () => {
    expect(assessSubmission({ name: 'Nquz Zusbir', message: '5115115958' }).action).toBe('reject');
    expect(assessSubmission({ name: 'Dana', message: 'A real sounding message', website: 'http://spam.example' }).action).toBe('drop');
    expect(assessSubmission({ name: 'Dana Whitfield', message: 'Is there a team tier?' }).action).toBe('allow');
  });
});
