import { Client, Suite, expectStatus, expect, expectEqual, unique, DEMO_PASSWORD } from '../lib';
import { totpCode } from '../../src/common/utils/totp.util';

/**
 * Two-factor authentication, exercised over HTTP so the enforcement is proven at
 * the login endpoint rather than at the helper that implements it.
 */
export async function run(suite: Suite): Promise<void> {
  const email = `${unique('twofa')}@example.test`;
  const password = 'Sup3rSecret!1';
  let session: Client;
  let secret = '';
  let recoveryCodes: string[] = [];

  await suite.test('two-factor setup: a fresh account can sign up and start enrolment', async () => {
    const c = new Client('twofa-register');
    const reg = await c.post('/auth/register', {
      firstName: 'Two', lastName: 'Factor', email, companyName: `Two Factor ${unique('co')}`, password,
    });
    expectStatus(reg, 201, 'register');
    session = new Client('twofa-session');
    expectStatus(await session.login(email, password), 201, 'login before 2FA');
  });

  await suite.test('two-factor setup requires the account password', async () => {
    const res = await session.post('/auth/2fa/setup', { password: 'wrong-password' });
    expectStatus(res, 401, 'setup with a wrong password');
  });

  await suite.test('two-factor setup returns a secret, an otpauth URL and recovery codes without enabling it', async () => {
    const res = await session.post('/auth/2fa/setup', { password });
    expectStatus(res, 201, 'setup');
    expect(typeof res.json.secret === 'string' && res.json.secret.length >= 16, 'a base32 secret must be returned');
    expect(String(res.json.otpauthUrl).startsWith('otpauth://totp/'), 'an otpauth URL must be returned');
    expect(Array.isArray(res.json.recoveryCodes) && res.json.recoveryCodes.length === 10, 'ten recovery codes must be returned');
    expect(res.json.enabled === false, 'setup alone must not enable 2FA');
    secret = res.json.secret;
    recoveryCodes = res.json.recoveryCodes;
    const status = await session.get('/auth/2fa/status');
    expectStatus(status, 200);
    expectEqual(status.json.enabled, false, '2FA must still be off after setup');
  });

  await suite.test('two-factor enrolment rejects a wrong code and stays off', async () => {
    const res = await session.post('/auth/2fa/enable', { code: '000000' });
    expectStatus(res, 400, 'enable with a wrong code');
    const status = await session.get('/auth/2fa/status');
    expectEqual(status.json.enabled, false, 'a failed enrolment must not enable 2FA');
  });

  await suite.test('two-factor enrolment with a valid code enables it', async () => {
    const res = await session.post('/auth/2fa/enable', { code: totpCode(secret) });
    expectStatus(res, 201, 'enable');
    expectEqual(res.json.enabled, true, 'enable response');
    const status = await session.get('/auth/2fa/status');
    expectEqual(status.json.enabled, true, 'status after enabling');
  });

  await suite.test('the password alone cannot create a session once 2FA is enabled', async () => {
    const c = new Client('password-only');
    const res = await c.post('/auth/login', { email, password });
    expectStatus(res, 401, 'password-only login');
    expectEqual(res.json.code, 'TWO_FACTOR_REQUIRED', 'the client must be told a second factor is needed');
    const setCookie = res.headers.get('set-cookie') || '';
    expect(!/session/i.test(setCookie), `no session cookie may be issued (got "${setCookie}")`);
    expectStatus(await c.get('/auth/me'), 401, 'the password-only client must not be authenticated');
  });

  await suite.test('a wrong second factor cannot create a session', async () => {
    const c = new Client('bad-code');
    const res = await c.post('/auth/login', { email, password, twoFactorCode: '000000' });
    expectStatus(res, 401, 'login with a wrong code');
    expectStatus(await c.get('/auth/me'), 401, 'no session after a wrong code');
  });

  await suite.test('password plus a valid code creates a session', async () => {
    const c = new Client('valid-code');
    const res = await c.post('/auth/login', { email, password, twoFactorCode: totpCode(secret) });
    expectStatus(res, 201, 'login with a valid code');
    expectStatus(await c.get('/auth/me'), 200, 'session from a 2FA login');
  });

  await suite.test('a recovery code works once and is then rejected', async () => {
    const code = recoveryCodes[0];
    const first = new Client('recovery-1');
    expectStatus(await first.post('/auth/login', { email, password, twoFactorCode: code }), 201, 'login with a recovery code');
    const second = new Client('recovery-2');
    const reuse = await second.post('/auth/login', { email, password, twoFactorCode: code });
    expectStatus(reuse, 401, 'a used recovery code must be rejected');
    expectStatus(await second.get('/auth/me'), 401, 'no session from a replayed recovery code');
  });

  await suite.test('disabling 2FA requires the password and a valid code', async () => {
    const noPassword = await session.post('/auth/2fa/disable', { password: 'wrong-password', code: totpCode(secret) });
    expectStatus(noPassword, 401, 'disable with a wrong password');
    const noCode = await session.post('/auth/2fa/disable', { password, code: '000000' });
    expectStatus(noCode, 400, 'disable with a wrong code');
    const status = await session.get('/auth/2fa/status');
    expectEqual(status.json.enabled, true, '2FA must stay on after failed disable attempts');
  });

  await suite.test('after disabling, the password alone signs in again', async () => {
    expectStatus(await session.post('/auth/2fa/disable', { password, code: totpCode(secret) }), 201, 'disable');
    const c = new Client('after-disable');
    const res = await c.post('/auth/login', { email, password });
    expectStatus(res, 201, 'login after 2FA was removed');
    expectStatus(await c.get('/auth/me'), 200, 'session after 2FA was removed');
  });

  await suite.test('a seeded demo password is unaffected for accounts without 2FA', async () => {
    const c = new Client('plain-login');
    expectStatus(await c.login('sarah@zentrix.example.com', DEMO_PASSWORD), 201, 'plain login');
  });

  // ── Organization-level requirement ────────────────────────────────────────
  await suite.test('an organization that requires 2FA restricts a member who has not enrolled', async () => {
    const email2 = `${unique('org2fa')}@example.test`;
    const password2 = 'Sup3rSecret!1';
    const owner = new Client('org2fa-owner');
    expectStatus(await owner.post('/auth/register', {
      firstName: 'Org', lastName: 'Policy', email: email2, companyName: `Policy Co ${unique('p')}`, password: password2,
    }), 201, 'register');
    expectStatus(await owner.patch('/organizations/current', { require2FA: true }), 200, 'set require2FA');

    const c = new Client('org2fa-login');
    const login = await c.post('/auth/login', { email: email2, password: password2 });
    expectStatus(login, 201, 'login is still allowed so the member can enrol');
    expectEqual(login.json.twoFactorEnrolmentRequired, true, 'the client is told enrolment is required');
    const blocked = await c.get('/leads');
    expectStatus(blocked, 403, 'a CRM read before enrolling');
    expectEqual(blocked.json.code, 'TWO_FACTOR_ENROLMENT_REQUIRED', 'the block names the reason');

    const setup = await c.post('/auth/2fa/setup', { password: password2 });
    expectStatus(setup, 201, 'enrolment is reachable from the restricted session');
    expectStatus(await c.post('/auth/2fa/enable', { code: totpCode(setup.json.secret) }), 201, 'enable');
    expectStatus(await c.get('/leads'), 200, 'the same session works once enrolled');
  });

  await suite.test('an organization without the requirement is unaffected', async () => {
    const email3 = `${unique('no2fa')}@example.test`;
    const c = new Client('no2fa');
    expectStatus(await c.post('/auth/register', {
      firstName: 'No', lastName: 'Policy', email: email3, companyName: `Free Co ${unique('f')}`, password: 'Sup3rSecret!1',
    }), 201, 'register');
    const fresh = new Client('no2fa-login');
    const login = await fresh.post('/auth/login', { email: email3, password: 'Sup3rSecret!1' });
    expectStatus(login, 201, 'login');
    expectEqual(login.json.twoFactorEnrolmentRequired, false, 'no enrolment demanded');
    expectStatus(await fresh.get('/leads'), 200, 'full access');
  });
}
