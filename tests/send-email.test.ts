import type { NextApiRequest, NextApiResponse } from 'next';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import handler, { NOREPLY_EMAIL, SUCCESS_MESSAGE } from '../src/pages/api/send-email';

const { sendViaMailService } = vi.hoisted(() => ({ sendViaMailService: vi.fn() }));
vi.mock('../src/utils/mail-service', () => ({ sendViaMailService }));

/** LAC-9922: the route forwards to mail.lacy.sh and never turns a refusal into a success. */

const call = async (body: Record<string, unknown>, method = 'POST') => {
  const out: { status?: number; json?: Record<string, unknown> } = {};
  const res = {
    status(code: number) {
      out.status = code;
      return this;
    },
    json(payload: Record<string, unknown>) {
      out.json = payload;
      return this;
    },
  } as unknown as NextApiResponse;
  const req = {
    method,
    body,
    headers: { 'x-forwarded-for': '198.51.100.7, 10.0.0.1' },
    socket: { remoteAddress: '10.0.0.1' },
  } as unknown as NextApiRequest;
  await handler(req, res);
  return out;
};

const enquiry = {
  name: 'Jordan Lee',
  email: 'jordan@example.com',
  tel: '',
  message: 'Do you have a drone shoot open next month?',
  website: '',
  timeOnPageMs: 12000,
};

describe('POST /api/send-email', () => {
  beforeEach(() => {
    sendViaMailService.mockReset();
    sendViaMailService.mockResolvedValue({ ok: true, id: 'em_1' });
  });

  it('forwards the visitor IP, dwell time and honeypot value', async () => {
    const out = await call({ ...enquiry, website: 'http://spam.example' });
    expect(out).toEqual({ status: 200, json: { message: SUCCESS_MESSAGE } });
    expect(sendViaMailService).toHaveBeenCalledWith({
      name: 'Jordan Lee',
      email: 'jordan@example.com',
      message: enquiry.message,
      honeypot: 'http://spam.example',
      timeOnPageMs: 12000,
      ip: '198.51.100.7',
    });
  });

  it('LAC-9707: a service refusal reaches the visitor as a failure', async () => {
    sendViaMailService.mockResolvedValue({ ok: false, error: 'Try again in a moment.' });
    const out = await call(enquiry);
    expect(out).toEqual({ status: 502, json: { error: 'Try again in a moment.' } });
  });

  it('delivers a phone-only enquiry with the number in the body', async () => {
    await call({ ...enquiry, email: '', tel: '704-555-0100' });
    expect(sendViaMailService).toHaveBeenCalledWith(
      expect.objectContaining({
        email: NOREPLY_EMAIL,
        message: expect.stringContaining('Phone: 704-555-0100'),
      })
    );
  });

  it('keeps an unparseable email in the body instead of dropping it', async () => {
    await call({ ...enquiry, email: 'jordan at example' });
    expect(sendViaMailService).toHaveBeenCalledWith(
      expect.objectContaining({
        email: NOREPLY_EMAIL,
        message: expect.stringContaining('Contact info given: jordan at example'),
      })
    );
  });

  it('rejects a missing name or contact before calling the service', async () => {
    expect((await call({ ...enquiry, name: '' })).status).toBe(422);
    expect((await call({ ...enquiry, email: '', tel: '' })).status).toBe(422);
    expect((await call({ ...enquiry, message: '' })).status).toBe(422);
    expect((await call(enquiry, 'GET')).status).toBe(405);
    expect(sendViaMailService).not.toHaveBeenCalled();
  });

  it('sends 0 for a missing or junk dwell time, so the service judges it', async () => {
    await call({ ...enquiry, timeOnPageMs: 'abc' });
    expect(sendViaMailService).toHaveBeenCalledWith(expect.objectContaining({ timeOnPageMs: 0 }));
  });
});
