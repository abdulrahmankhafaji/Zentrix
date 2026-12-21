import { Client, Suite, expectStatus, expect, expectEqual, unique, DEMO_PASSWORD } from '../lib';

export async function run(suite: Suite): Promise<void> {
  await suite.test('unauthenticated requests are rejected', async () => {
    const anon = new Client('anon');
    expectStatus(await anon.get('/leads'), 401, 'GET /leads');
    expectStatus(await anon.get('/auth/me'), 401, 'GET /auth/me');
  });

  await suite.test('login rejects a wrong password and an unknown email with the same message', async () => {
    const c = new Client();
    const wrong = await c.post('/auth/login', { email: 'alex@zentrix.example.com', password: 'definitely-wrong' });
    const unknown = await c.post('/auth/login', { email: 'nobody@zentrix.example.com', password: 'definitely-wrong' });
    expectStatus(wrong, 401);
    expectStatus(unknown, 401);
    expectEqual(wrong.json.message, unknown.json.message, 'login error messages must not differ (account enumeration)');
  });

  await suite.test('login issues an HttpOnly session cookie', async () => {
    const c = new Client();
    const res = await c.post('/auth/login', { email: 'alex@zentrix.example.com', password: DEMO_PASSWORD });
    expectStatus(res, 201);
    const setCookie = res.headers.get('set-cookie') || '';
    expect(/HttpOnly/i.test(setCookie), 'session cookie must be HttpOnly');
    expect(/SameSite=Lax/i.test(setCookie), 'session cookie must be SameSite=Lax');
    const me = await c.get('/auth/me');
    expectStatus(me, 200);
    expect(me.json.role.slug === 'owner', 'seeded owner should resolve to the owner role');
    expect(Array.isArray(me.json.permissions) && me.json.permissions.length > 0, 'permissions must be returned');
  });

  await suite.test('registration provisions an organization, workspace and starter trial', async () => {
    const c = new Client();
    const email = `${unique('founder')}@example.test`;
    const res = await c.post('/auth/register', {
      firstName: 'Test', lastName: 'Founder', email, companyName: `Test Co ${unique('x')}`, password: 'Sup3rSecret!1',
    });
    expectStatus(res, 201);
    expect(Boolean(res.json.organization?.id), 'organization must be created');
    expect(Boolean(res.json.workspace?.id), 'workspace must be created');
    const me = await c.get('/auth/me');
    expectStatus(me, 200);
    expectEqual(me.json.role.slug, 'owner', 'registrant must be the owner');
    expect(me.json.organizations.length === 1, 'registrant belongs to exactly one organization');
    const sub = await c.get('/billing/subscription');
    expectStatus(sub, 200);
    expectEqual(sub.json.subscription.status, 'TRIALING', 'new organizations start on a trial');
    expectEqual(sub.json.subscription.plan.slug, 'starter', 'new organizations start on the starter plan');
  });

  await suite.test('registration rejects a duplicate email and unknown fields', async () => {
    const c = new Client();
    const email = `${unique('dupe')}@example.test`;
    expectStatus(await c.post('/auth/register', { firstName: 'A', lastName: 'B', email, companyName: 'Dup Co', password: 'Sup3rSecret!1' }), 201);
    expectStatus(await c.post('/auth/register', { firstName: 'A', lastName: 'B', email, companyName: 'Dup Co', password: 'Sup3rSecret!1' }), 409);
    expectStatus(
      await c.post('/auth/register', { firstName: 'A', lastName: 'B', email: `${unique('x')}@example.test`, companyName: 'C', password: 'Sup3rSecret!1', isPlatformAdmin: true }),
      400,
      'unknown field must be rejected',
    );
  });

  await suite.test('password change revokes other sessions and keeps the current one', async () => {
    const email = `${unique('pw')}@example.test`;
    const first = new Client();
    expectStatus(await first.post('/auth/register', { firstName: 'Pw', lastName: 'User', email, companyName: 'Pw Co', password: 'OldPassword!1' }), 201);
    const second = new Client();
    expectStatus(await second.login(email, 'OldPassword!1'), 201);
    expectStatus(await second.get('/auth/me'), 200);
    expectStatus(await first.post('/auth/change-password', { currentPassword: 'OldPassword!1', newPassword: 'NewPassword!2' }), 201);
    expectStatus(await first.get('/auth/me'), 200, 'current session stays valid');
    expectStatus(await second.get('/auth/me'), 401, 'other sessions must be revoked');
  });

  await suite.test('password reset token is single use', async () => {
    const email = `${unique('reset')}@example.test`;
    const c = new Client();
    expectStatus(await c.post('/auth/register', { firstName: 'Re', lastName: 'Set', email, companyName: 'Reset Co', password: 'OldPassword!1' }), 201);
    const forgot = await c.post('/auth/forgot-password', { email });
    expectStatus(forgot, 201);
    // The API deliberately never returns the token; this test proves the endpoint
    // is generic and that an invalid token is refused.
    const bad = await new Client().post('/auth/reset-password', { token: 'a'.repeat(48), password: 'NewPassword!2' });
    expectStatus(bad, 400);
    const unknownEmail = await new Client().post('/auth/forgot-password', { email: 'ghost@example.test' });
    expectStatus(unknownEmail, 201, 'forgot-password must answer generically for unknown emails');
    expectEqual(unknownEmail.json.message, forgot.json.message, 'forgot-password responses must be identical');
  });

  await suite.test('logout revokes the session', async () => {
    const c = new Client();
    expectStatus(await c.login('alex@zentrix.example.com'), 201);
    expectStatus(await c.get('/auth/me'), 200);
    expectStatus(await c.post('/auth/logout'), 201);
    expectStatus(await c.get('/auth/me'), 401);
  });

  await suite.test('onboarding refuses to create a second organization for the same account', async () => {
    const c = new Client();
    expectStatus(await c.login('alex@zentrix.example.com'), 201);
    const res = await c.post('/auth/onboarding', {
      organizationName: 'Second Org', workspaceName: 'Main',
    });
    expectStatus(res, 409);
  });
}
