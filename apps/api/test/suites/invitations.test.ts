import { Client, Suite, expectStatus, expect, unique, DEMO_PASSWORD } from '../lib';

export async function run(suite: Suite): Promise<void> {
  const owner = new Client('owner');
  expectStatus(await owner.login('alex@zentrix.example.com'), 201);
  const roles = await owner.get('/roles');
  const repRole = roles.json.roles.find((r: any) => r.slug === 'sales_rep');

  await suite.test('invitation lookup is public and reveals no secrets', async () => {
    const email = `${unique('invitee')}@example.test`;
    const created = await owner.post('/invitations', { email, roleId: repRole.id, teamName: 'EMEA' });
    expectStatus(created, 201);
    expect(created.json.tokenHash === undefined, 'token hash must never be returned');
    const token = new URL(created.json.inviteUrl).searchParams.get('token')!;
    expect(Boolean(token), 'invite url must contain a token');
    const anon = new Client('anon');
    const lookup = await anon.get(`/invitations/lookup/${token}`);
    expectStatus(lookup, 200);
    expect(lookup.json.email === email, 'lookup returns the invited email');
    expect(lookup.json.hasExistingAccount === false, 'new address has no account yet');
    expect(lookup.json.roleName === 'Sales Representative', 'lookup returns the role name');
    expect(!JSON.stringify(lookup.json).includes('tokenHash'), 'lookup must not leak the token hash');
    // cleanup
    const list = await owner.get('/invitations');
    const row = list.json.data.find((i: any) => i.email === email);
    expectStatus(await owner.post(`/invitations/${row.id}/revoke`), 201);
  });

  await suite.test('a new person accepts an invitation and lands signed in with the invited role', async () => {
    const email = `${unique('newhire')}@example.test`;
    const created = await owner.post('/invitations', { email, roleId: repRole.id });
    expectStatus(created, 201);
    const token = new URL(created.json.inviteUrl).searchParams.get('token')!;
    const invitee = new Client('invitee');
    const accepted = await invitee.post('/invitations/accept', { token, firstName: 'New', lastName: 'Hire', password: 'HirePass!23' });
    expectStatus(accepted, 201);
    expect(accepted.json.role.slug === 'sales_rep', 'membership uses the invited role');
    const me = await invitee.get('/auth/me');
    expectStatus(me, 200);
    expect(me.json.user.email === email, 'accepted user is signed in');
    expect(me.json.role.slug === 'sales_rep', 'active role is the invited role');
    // They can do exactly what the role allows.
    const lead = await invitee.post('/leads', { firstName: 'Hired', lastName: 'Rep' });
    expectStatus(lead, 201);
    expectStatus(await invitee.del(`/leads/${lead.json.id}`), 403, 'sales rep cannot delete');
    expectStatus(await owner.del(`/leads/${lead.json.id}`), 200);
  });

  await suite.test('an accepted invitation cannot be replayed', async () => {
    const email = `${unique('replay')}@example.test`;
    const created = await owner.post('/invitations', { email, roleId: repRole.id });
    const token = new URL(created.json.inviteUrl).searchParams.get('token')!;
    const first = new Client();
    expectStatus(await first.post('/invitations/accept', { token, firstName: 'Re', lastName: 'Play', password: 'ReplayPass!1' }), 201);
    const second = new Client();
    expectStatus(await second.post('/invitations/accept', { token, firstName: 'Re', lastName: 'Play', password: 'ReplayPass!1' }), 410);
  });

  await suite.test('a revoked invitation is refused', async () => {
    const email = `${unique('revoked')}@example.test`;
    const created = await owner.post('/invitations', { email, roleId: repRole.id });
    const token = new URL(created.json.inviteUrl).searchParams.get('token')!;
    expectStatus(await owner.post(`/invitations/${created.json.id}/revoke`), 201);
    expectStatus(await new Client().post('/invitations/accept', { token, firstName: 'No', lastName: 'Body', password: 'RevokedPass!1' }), 410);
    expectStatus(await new Client().get(`/invitations/lookup/${token}`), 410);
  });

  await suite.test('an existing account must present its own password to accept', async () => {
    const email = `${unique('existing')}@example.test`;
    const self = new Client();
    expectStatus(await self.post('/auth/register', { firstName: 'Existing', lastName: 'User', email, companyName: 'Existing Co', password: 'ExistingPass!1' }), 201);
    const created = await owner.post('/invitations', { email, roleId: repRole.id });
    const token = new URL(created.json.inviteUrl).searchParams.get('token')!;
    const attacker = new Client();
    expectStatus(await attacker.post('/invitations/accept', { token, password: 'WrongPassword!1' }), 403, 'wrong password for existing account');
    const ok = await self.post('/invitations/accept', { token, password: 'ExistingPass!1' });
    expectStatus(ok, 201);
    expect(ok.json.organizationId, 'membership accepted for the existing account');
  });

  await suite.test('duplicate and already-member invitations are refused', async () => {
    const email = `${unique('dup')}@example.test`;
    expectStatus(await owner.post('/invitations', { email, roleId: repRole.id }), 201);
    expectStatus(await owner.post('/invitations', { email, roleId: repRole.id }), 409, 'duplicate pending invite');
    expectStatus(
      await owner.post('/invitations', { email: 'sarah@zentrix.example.com', roleId: repRole.id }),
      409,
      'already a member',
    );
  });

  await suite.test('inviting with an unknown role or a foreign role is refused', async () => {
    expectStatus(await owner.post('/invitations', { email: `${unique('x')}@example.test`, roleId: 'not-a-role' }), 400);
    const b = new Client('orgB');
    expectStatus(await b.login('layla@horizon.example.com'), 201);
    const rolesB = await b.get('/roles');
    const ownerRoleB = rolesB.json.roles.find((r: any) => r.slug === 'owner');
    expectStatus(await owner.post('/invitations', { email: `${unique('y')}@example.test`, roleId: ownerRoleB.id }), 400);
  });
}
