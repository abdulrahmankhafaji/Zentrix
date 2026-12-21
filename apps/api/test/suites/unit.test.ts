import { Client, Suite, expect, expectEqual, expectStatus } from '../lib';
import { base32Encode, totpCode, verifyTotp } from '../../src/common/utils/totp.util';
import { RedisService } from '../../src/common/services/redis.service';
import { RedisThrottlerStorage } from '../../src/common/services/throttler-redis.storage';
import { buildInvitationEmail, buildPasswordResetEmail, buildSecurityNoticeEmail } from '../../src/common/services/email.service';
import { parseCsv } from '../../src/modules/data-management/data-management.module';
import { round2, sumMoney, toNum } from '../../src/common/utils/money.util';
import { csvEscape, toCsv } from '../../src/common/utils/security.util';

/** Pure-function tests: no HTTP, no database. */
export async function runUnit(suite: Suite): Promise<void> {
  await suite.test('CSV parser handles quotes, escaped quotes and CRLF', async () => {
    const parsed = parseCsv('\uFEFFname,company,note\r\n"Ada","Acme, Inc.","said ""hi"""\r\nBob,Globex,\r\n');
    expectEqual(parsed.headers, ['name', 'company', 'note'], 'headers parsed');
    expectEqual(parsed.rows.length, 2, 'two data rows (trailing blank line ignored)');
    expectEqual(parsed.rows[0].company, 'Acme, Inc.', 'comma inside quotes preserved');
    expectEqual(parsed.rows[0].note, 'said "hi"', 'escaped quotes unescaped');
    expectEqual(parsed.rows[1].name, 'Bob', 'second row parsed');
  });

  await suite.test('CSV export neutralises every formula prefix', async () => {
    expectEqual(csvEscape('=1+1'), "'=1+1", 'equals');
    expectEqual(csvEscape('+1'), "'+1", 'plus');
    expectEqual(csvEscape('-1'), "'-1", 'minus');
    expectEqual(csvEscape('@cmd'), "'@cmd", 'at');
    expectEqual(csvEscape('a,b'), '"a,b"', 'comma quoted');
    expect(toCsv(['a'], [['b']]).startsWith('\uFEFF'), 'BOM for Excel');
  });

  await suite.test('money helpers accept numbers, strings and Decimal-like values', async () => {
    const decimalLike = { toNumber: () => 12.345, toFixed: () => '12.35' };
    expectEqual(toNum(decimalLike), 12.345, 'Decimal-like value');
    expectEqual(toNum('7.5'), 7.5, 'numeric string');
    expectEqual(toNum(null), 0, 'null');
    expectEqual(round2(15000.555), 15000.56, 'rounds half up to 2dp');
    expectEqual(sumMoney([1.005, '2.005', decimalLike]), 15.36, 'sums mixed representations to 2dp');
  });

  await suite.test('invitation email contains the accept link and expiry, nothing else', async () => {
    const expiresAt = new Date('2026-12-28T00:00:00Z');
    const msg = buildInvitationEmail({
      to: 'new@example.test', organizationName: 'Acme', inviterName: 'Alex Morgan',
      roleName: 'Sales Representative', token: 'tok_abc123', expiresAt,
    });
    expect(msg.subject.includes('Acme'), 'subject names the organization');
    expect(msg.text.includes('/accept-invitation?token=tok_abc123'), 'link contains the token');
    expect(msg.text.includes('2026-12-28'), 'expiry date included');
    expect(!msg.text.toLowerCase().includes('password'), 'invitation does not mention a password');
  });

  await suite.test('password reset email is single-purpose and links the reset route', async () => {
    const msg = buildPasswordResetEmail({ to: 'user@example.test', token: 'reset_1', expiresAt: new Date('2026-12-21T10:00:00Z') });
    expect(msg.text.includes('/reset-password?token=reset_1'), 'reset link');
    expect(msg.text.includes('works once'), 'states single use');
  });

  await suite.test('security notice email carries the message it was given', async () => {
    const msg = buildSecurityNoticeEmail({ to: 'user@example.test', name: 'Sam', message: 'Two-factor authentication was enabled.' });
    expect(msg.text.includes('Sam') && msg.text.includes('Two-factor authentication was enabled.'), 'notice body');
  });

  await suite.test('TOTP matches the RFC 6238 test vector', async () => {
    // RFC 6238 Appendix B, SHA-1, secret "12345678901234567890", T = 59s.
    const secret = base32Encode(Buffer.from('12345678901234567890', 'ascii'));
    expectEqual(totpCode(secret, 59_000), '287082', 'RFC vector at T=59');
    expect(verifyTotp(secret, '287082', 0, 59_000), 'the vector verifies at the same instant');
    expect(!verifyTotp(secret, '287082', 0, 59_000 + 5 * 60_000), 'an old code falls outside the window');
    expect(!verifyTotp(secret, '12345', 1, 59_000), 'a five-digit code is rejected');
  });

  await suite.test('rate limiting counts in-process when REDIS_URL is unset', async () => {
    const previous = process.env.REDIS_URL;
    delete process.env.REDIS_URL;
    try {
      const storage = new RedisThrottlerStorage(new RedisService());
      const first = await storage.increment('k', 60_000, 2, 0, 'default');
      const second = await storage.increment('k', 60_000, 2, 0, 'default');
      expectEqual([first.totalHits, second.totalHits], [1, 2], 'in-memory counters');
      expect(!storage.isDegraded(), 'no Redis configured means no degradation');
    } finally {
      if (previous !== undefined) process.env.REDIS_URL = previous;
    }
  });

  await suite.test('an unreachable Redis degrades to in-process counting instead of failing', async () => {
    const previous = process.env.REDIS_URL;
    // Port 1 is closed: the client must fail fast and fall back, not throw.
    process.env.REDIS_URL = 'redis://127.0.0.1:1';
    try {
      const redis = new RedisService();
      const storage = new RedisThrottlerStorage(redis);
      const record = await storage.increment('degraded', 60_000, 5, 0, 'default');
      expectEqual(record.totalHits, 1, 'the request is still counted');
      expect(storage.isDegraded(), 'the storage reports it is counting locally');
      expectEqual(await redis.ping(), 'UNREACHABLE', 'health reports the truth');
    } finally {
      if (previous === undefined) delete process.env.REDIS_URL; else process.env.REDIS_URL = previous;
    }
  });

  await suite.test('health reports Redis as not configured when REDIS_URL is unset', async () => {
    const c = new Client('health');
    const res = await c.get('/health');
    expectStatus(res, 200, 'health');
    expectEqual(res.json.redis, 'NOT_CONFIGURED', 'redis status');
  });
}
