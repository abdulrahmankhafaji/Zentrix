import { Client, Suite, expectStatus, expect, unique, DEMO_PASSWORD } from '../lib';

/**
 * RBAC matrix plus the privilege-escalation paths that were open before the
 * repair: self-promotion through a membership PATCH, a custom role named
 * "Owner", and granting permissions the actor does not hold.
 */
export async function run(suite: Suite): Promise<void> {
  const owner = new Client('owner');
  const viewer = new Client('viewer');
  const manager = new Client('manager');
  const rep = new Client('rep');
  expectStatus(await owner.login('alex@zentrix.example.com'), 201);
  expectStatus(await viewer.login('olivia@zentrix.example.com'), 201);
  expectStatus(await manager.login('sarah@zentrix.example.com'), 201);
  expectStatus(await rep.login('michael@zentrix.example.com'), 201);

  const roles = await owner.get('/roles');
  expectStatus(roles, 200);
  const ownerRole = roles.json.roles.find((r: any) => r.slug === 'owner');
  const adminRole = roles.json.roles.find((r: any) => r.slug === 'admin');
  const viewerRole = roles.json.roles.find((r: any) => r.slug === 'viewer');
  expect(Boolean(ownerRole && adminRole && viewerRole), 'seeded system roles must exist');

  const members = await owner.get('/team/members');
  const viewerMembership = members.json.data.find((m: any) => m.email === 'olivia@zentrix.example.com');
  const managerMembership = members.json.data.find((m: any) => m.email === 'sarah@zentrix.example.com');

  await suite.test('viewer is read-only across CRM writes', async () => {
    expectStatus(await viewer.get('/leads'), 200, 'viewer can read');
    expectStatus(await viewer.post('/leads', { firstName: 'V', lastName: 'W' }), 403, 'viewer create lead');
    expectStatus(await viewer.post('/deals', { name: 'V Deal' }), 403, 'viewer create deal');
    expectStatus(await viewer.post('/tasks', { title: 'V Task' }), 403, 'viewer create task');
    expectStatus(await viewer.del('/contacts/whatever'), 403, 'viewer delete contact');
    expectStatus(await viewer.patch(`/team/members/${viewerMembership.id}`, { status: 'SUSPENDED' }), 403, 'viewer manage team');
    expectStatus(await viewer.get('/team/members'), 200, 'viewer can see team');
  });

  await suite.test('sales rep cannot delete records it can update', async () => {
    const lead = await rep.post('/leads', { firstName: 'Rep', lastName: 'Lead' });
    expectStatus(lead, 201);
    expectStatus(await rep.patch(`/leads/${lead.json.id}`, { notes: 'rep note' }), 200);
    expectStatus(await rep.del(`/leads/${lead.json.id}`), 403, 'rep delete lead');
    expectStatus(await rep.post('/contacts', { firstName: 'Rep', lastName: 'Contact' }), 201);
    expectStatus(await rep.del('/companies/anything'), 403, 'rep delete company');
    expectStatus(await owner.del(`/leads/${lead.json.id}`), 200);
  });

  await suite.test('sales manager cannot change organization settings or delete the organization', async () => {
    expectStatus(await manager.patch('/organizations/current', { name: 'Renamed' }), 403, 'manager org update');
    expectStatus(await manager.del('/organizations/current'), 403, 'manager org delete');
    expectStatus(await manager.get('/organizations/current'), 403, 'manager org read (no settings permission)');
  });

  await suite.test('a member cannot promote themselves to Owner', async () => {
    const res = await manager.patch(`/team/members/${managerMembership.id}`, { roleId: ownerRole.id });
    expectStatus(res, 403, 'self-promotion to owner must be refused');
    const after = await owner.get('/team/members');
    const stillManager = after.json.data.find((m: any) => m.email === 'sarah@zentrix.example.com');
    expect(stillManager.roleSlug === 'sales_manager', 'role must be unchanged after the refused promotion');
  });

  await suite.test('a member cannot promote anyone else above their own permissions', async () => {
    const res = await manager.patch(`/team/members/${viewerMembership.id}`, { roleId: ownerRole.id });
    expectStatus(res, 403, 'manager granting the owner role');
    const res2 = await manager.patch(`/team/members/${viewerMembership.id}`, { roleId: adminRole.id });
    expectStatus(res2, 403, 'manager granting the admin role (holds fewer permissions)');
  });

  await suite.test('a role belonging to another organization cannot be assigned', async () => {
    const b = new Client('orgB');
    expectStatus(await b.login('layla@horizon.example.com'), 201);
    const rolesB = await b.get('/roles');
    const ownerRoleB = rolesB.json.roles.find((r: any) => r.slug === 'owner');
    expectStatus(await owner.patch(`/team/members/${viewerMembership.id}`, { roleId: ownerRoleB.id }), 400);
  });

  await suite.test('a custom role named "Owner" cannot inherit the owner bypass', async () => {
    const created = await owner.post('/roles', { name: 'Owner', permissionKeys: ['dashboard.view'] });
    expectStatus(created, 400, 'reserved role names must be refused');
    const sneaky = await owner.post('/roles', { name: 'Owner Clone', permissionKeys: ['dashboard.view'] });
    expectStatus(sneaky, 201);
    const assigned = await owner.patch(`/team/members/${viewerMembership.id}`, { roleId: sneaky.json.id });
    expectStatus(assigned, 200);
    // The cloned role has only dashboard.view, so a write must still be refused.
    expectStatus(await viewer.post('/leads', { firstName: 'Esc', lastName: 'Alate' }), 403, 'clone role must not bypass permissions');
    expectStatus(await viewer.get('/roles'), 403, 'clone role has no roles.view');
    // restore
    expectStatus(await owner.patch(`/team/members/${viewerMembership.id}`, { roleId: viewerRole.id }), 200);
    expectStatus(await viewer.post('/leads', { firstName: 'Still', lastName: 'Viewer' }), 403);
  });

  await suite.test('an admin cannot grant permissions it does not hold', async () => {
    const adminClient = new Client('admin');
    const adminUser = members.json.data.find((m: any) => m.roleSlug === 'admin');
    // Promote a fresh user to admin using the owner, then try to escalate.
    const email = `${unique('admin')}@example.test`;
    const invite = await owner.post('/invitations', { email, roleId: adminRole.id });
    expectStatus(invite, 201);
    const token = new URL(invite.json.inviteUrl).searchParams.get('token')!;
    expectStatus(await adminClient.post('/invitations/accept', { token, firstName: 'Ad', lastName: 'Min', password: 'AdminPass!1' }), 201);
    const rolesAfter = await adminClient.get('/roles');
    expectStatus(rolesAfter, 200);
    const ownerRoleNow = rolesAfter.json.roles.find((r: any) => r.slug === 'owner');
    expectStatus(await adminClient.patch(`/roles/${ownerRoleNow.id}`, { permissionKeys: ['dashboard.view'] }), 403, 'admin editing the system owner role');
    const custom = await adminClient.post('/roles', { name: `Custom ${unique('r')}`, permissionKeys: ['organization.settings.delete'] });
    expectStatus(custom, 403, 'admin creating a role with a permission it does not hold');
    expect(Boolean(adminUser), 'seeded admin membership exists');
  });

  await suite.test('the last owner cannot be demoted or removed', async () => {
    const orgs = await owner.get('/auth/me');
    const ownerUserId = orgs.json.user.id;
    const list = await owner.get('/team/members');
    const ownerMembership = list.json.data.find((m: any) => m.userId === ownerUserId);
    expectStatus(await owner.patch(`/team/members/${ownerMembership.id}`, { roleId: viewerRole.id }), 403, 'demote last owner');
    expectStatus(await owner.del(`/team/members/${ownerMembership.id}`), 403, 'remove last owner');
  });

  await suite.test('super-admin routes stay closed to organization owners', async () => {
    expectStatus(await owner.get('/super-admin/dashboard'), 403);
    expectStatus(await owner.post('/super-admin/plans', { name: 'Free', monthlyPrice: 0, annualPrice: 0 }), 403);
    const sa = new Client('super');
    expectStatus(await sa.login('superadmin@zentrix.example.com'), 201);
    expectStatus(await sa.get('/super-admin/dashboard'), 200);
  });
}

/** Platform-level audit trail (super admin actions). */
export async function runPlatformAudit(suite: Suite): Promise<void> {
  const sa = new Client('super');
  expectStatus(await sa.login('superadmin@zentrix.example.com'), 201);

  await suite.test('platform admin actions are recorded in an append-only audit log', async () => {
    const plans = await sa.get('/super-admin/plans');
    expectStatus(plans, 200);
    const plan = plans.json.plans[0];
    const updated = await sa.patch(`/super-admin/plans/${plan.id}`, { description: `Audit probe ${Date.now()}` });
    expectStatus(updated, 200);

    const orgs = await sa.get('/super-admin/organizations');
    const org = orgs.json.data.find((o: any) => o.slug === 'horizon-ventures');
    expect(Boolean(org), 'second tenant exists');
    expectStatus(await sa.patch(`/super-admin/organizations/${org.id}/status`, { status: 'TRIAL' }), 200);

    const logs = await sa.get('/super-admin/audit-logs?limit=50');
    expectStatus(logs, 200);
    expect(logs.json.data.some((l: any) => l.action === 'PLAN_UPDATED'), 'plan update recorded');
    expect(logs.json.data.some((l: any) => l.action === 'ORGANIZATION_STATUS_CHANGED' && l.entityId === org.id), 'org status change recorded');
    expect(logs.json.data.every((l: any) => Boolean(l.actorEmail)), 'actor identity recorded');
  });

  await suite.test('the platform audit log cannot be edited or deleted through the API', async () => {
    const logs = await sa.get('/super-admin/audit-logs?limit=1');
    const row = logs.json.data[0];
    expect(Boolean(row), 'at least one audit row exists');
    expectStatus(await sa.patch(`/super-admin/audit-logs/${row.id}`, { summary: 'tampered' }), 404);
    expectStatus(await sa.request('DELETE', `/super-admin/audit-logs/${row.id}`), 404);
    const after = await sa.get('/super-admin/audit-logs?limit=1');
    expect(after.json.data[0].summary === row.summary, 'row is unchanged');
  });
}
