import { Client, Suite, expectStatus, expect, unique } from '../lib';

/** Server-side enforcement of plan entitlements and input validation. */
export async function run(suite: Suite): Promise<void> {
  const email = `${unique('limits')}@example.test`;
  const founder = new Client('founder');
  expectStatus(await founder.post('/auth/register', {
    firstName: 'Limit', lastName: 'Tester', email, companyName: `Limits Co ${unique('x')}`, password: 'LimitsPass!1',
  }), 201);

  const roles = await founder.get('/roles');
  const repRole = roles.json.roles.find((r: any) => r.slug === 'sales_rep');

  await suite.test('starter plan caps seats at 3 including pending invitations', async () => {
    // 1 active member + 2 pending invitations = 3 seats.
    expectStatus(await founder.post('/invitations', { email: `${unique('seat1')}@example.test`, roleId: repRole.id }), 201);
    expectStatus(await founder.post('/invitations', { email: `${unique('seat2')}@example.test`, roleId: repRole.id }), 201);
    const third = await founder.post('/invitations', { email: `${unique('seat3')}@example.test`, roleId: repRole.id });
    expectStatus(third, 403, 'fourth seat must be refused');
    expect(/plan allows 3 seats/i.test(third.json.message), 'refusal explains the plan limit');
  });

  await suite.test('accepting an invitation re-checks the seat limit', async () => {
    const invites = await founder.get('/invitations');
    const pending = invites.json.data.filter((i: any) => i.status === 'PENDING');
    expect(pending.length === 2, 'two pending invitations exist');
    // Accepting is allowed because pending invitations already reserve the seats.
    const resend = await founder.post(`/invitations/${pending[0].id}/resend`);
    expectStatus(resend, 201);
    const token = new URL(resend.json.inviteUrl).searchParams.get('token')!;
    const invitee = new Client();
    expectStatus(await invitee.post('/invitations/accept', { token, firstName: 'Seat', lastName: 'One', password: 'SeatPass!123' }), 201);
    // Still at the cap: 2 active members + 1 pending invitation.
    expectStatus(await founder.post('/invitations', { email: `${unique('seat4')}@example.test`, roleId: repRole.id }), 403);
  });

  await suite.test('starter plan caps active workspaces at 1', async () => {
    const list = await founder.get('/workspaces');
    expectStatus(list, 200);
    expect(list.json.length === 1, 'registration creates exactly one workspace');
    expectStatus(await founder.post('/workspaces', { name: 'Second Workspace' }), 403);
  });

  await suite.test('validation rejects unknown fields, bad enums and oversized input', async () => {
    const owner = new Client();
    expectStatus(await owner.login('alex@zentrix.example.com'), 201);
    expectStatus(await owner.post('/leads', { firstName: 'A', lastName: 'B', organizationId: 'other' }), 400, 'unknown field');
    expectStatus(await owner.post('/leads', { firstName: 'A', lastName: 'B', priority: 'URGENT' }), 400, 'invalid enum');
    expectStatus(await owner.post('/leads', { firstName: 'A', lastName: 'B', score: 500 }), 400, 'score out of range');
    expectStatus(await owner.post('/leads', { firstName: 'A'.repeat(200), lastName: 'B' }), 400, 'oversized name');
    expectStatus(await owner.post('/leads', { firstName: 'A', lastName: 'B', estimatedValue: -5 }), 400, 'negative money');
    expectStatus(await owner.post('/leads', { firstName: 'A', lastName: 'B', email: 'not-an-email' }), 400, 'invalid email');
    expectStatus(await owner.post('/companies', { name: 'X', status: 'DELETED' }), 400, 'invalid company status');
    expectStatus(await owner.post('/deals', { name: 'X', probability: 500 }), 400, 'probability out of range');
    expectStatus(await owner.post('/deals', { name: 'X', expectedCloseDate: 'soon' }), 400, 'invalid date');
    expectStatus(await owner.post('/roles', { name: 'Bad', permissionKeys: ['not.a.permission'] }), 400, 'unknown permission');
  });

  await suite.test('pagination is bounded and stable', async () => {
    const owner = new Client();
    expectStatus(await owner.login('alex@zentrix.example.com'), 201);
    const big = await owner.get('/leads?limit=9999&page=1');
    expectStatus(big, 200);
    expect(big.json.meta.limit === 100, 'limit capped at 100');
    const negative = await owner.get('/leads?page=-4&limit=-2');
    expectStatus(negative, 200);
    expect(negative.json.meta.page === 1 && negative.json.meta.limit === 1, 'negative values normalised');
  });

  await suite.test('search requires at least one CRM view permission', async () => {
    const owner = new Client();
    expectStatus(await owner.login('alex@zentrix.example.com'), 201);
    const role = await owner.post('/roles', { name: `Notif Only ${unique('r')}`, permissionKeys: ['notifications.view'] });
    expectStatus(role, 201);
    // Reuse an existing member so the test does not consume a plan seat.
    const members = await owner.get('/team/members');
    const viewer = members.json.data.find((m: any) => m.email === 'olivia@zentrix.example.com');
    expect(Boolean(viewer), 'seeded viewer membership exists');
    expectStatus(await owner.patch(`/team/members/${viewer.id}`, { roleId: role.json.id }), 200);

    const limited = new Client();
    expectStatus(await limited.login('olivia@zentrix.example.com'), 201);
    expectStatus(await limited.get('/search?q=acme'), 403, 'no CRM view permission');
    expectStatus(await limited.get('/notifications'), 200, 'the permission they do hold still works');

    const roles = await owner.get('/roles');
    const viewerRole = roles.json.roles.find((r: any) => r.slug === 'viewer');
    expectStatus(await owner.patch(`/team/members/${viewer.id}`, { roleId: viewerRole.id }), 200);
  });

  await suite.test('AI quota is recorded against the current month', async () => {
    const owner = new Client();
    expectStatus(await owner.login('alex@zentrix.example.com'), 201);
    const before = await owner.get('/ai/conversations');
    expectStatus(before, 200);
    const conv = await owner.post('/ai/conversations', { title: 'Quota probe' });
    expectStatus(conv, 201);
    const msg = await owner.post(`/ai/conversations/${conv.json.id}/messages`, { content: 'Summarise my pipeline' });
    expectStatus(msg, 201);
    expect(/Local analysis/i.test(msg.json.content), 'local mode is labelled in the answer');
    const after = await owner.get('/ai/conversations');
    expect(after.json.usage.used === before.json.usage.used + 1, 'usage counter incremented for this month');
    expect(after.json.usage.period === 'month', 'quota window is monthly');
    expect(after.json.aiMode === 'DEMO_LOCAL', 'mode is reported honestly');
    expectStatus(await owner.del(`/ai/conversations/${conv.json.id}`), 200);
  });
}
