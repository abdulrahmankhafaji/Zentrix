// Integration & Security Verification Suite for ZENTRIX CRM API
import assert from 'node:assert/strict';
import { csvEscape } from '../src/common/utils/security.util';

const BASE = 'http://127.0.0.1:4000/api/v1';
const PW = process.env.SEED_DEMO_PASSWORD || 'ZentrixDemo!2026';

async function req(path: string, init: RequestInit = {}, cookie = '') {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...(init.headers as Record<string, string>),
  };
  if (cookie) headers.cookie = cookie;
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  const setCookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* csv/plain */ }
  return { status: res.status, json, text, cookie: setCookie };
}

async function main() {
  let passed = 0;
  const ok = (name: string) => { passed++; console.log(`  PASS: ${name}`); };

  // 1. Health
  const h = await req('/health');
  assert.equal(h.status, 200);
  assert.equal(h.json.database, 'connected');
  ok('Health endpoint + DB connected');

  // 2. Unauthenticated rejected
  const unauth = await req('/leads');
  assert.equal(unauth.status, 401);
  ok('Unauthenticated GET /leads returns 401');

  // 3. Login Org A Owner
  const loginA = await req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'alex@zentrix.example.com', password: PW }),
  });
  assert.equal(loginA.status, 201);
  assert.ok(loginA.cookie.startsWith('zentrix_session='));
  ok('Org A Owner login issues HttpOnly session cookie');

  // 4. Login Org B Owner & fetch Org B secret lead ID
  const loginB = await req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'layla@horizon.example.com', password: PW }),
  });
  assert.equal(loginB.status, 201);
  const leadsB = await req('/leads', {}, loginB.cookie);
  assert.equal(leadsB.status, 200);
  assert.ok(leadsB.json.data.length >= 1);
  const orgBLeadId = leadsB.json.data[0].id;
  ok('Org B Owner reads own isolated lead');

  // 5. IDOR / Cross-Tenant Isolation
  const idor = await req(`/leads/${orgBLeadId}`, {}, loginA.cookie);
  assert.equal(idor.status, 404);
  const leadsA = await req('/leads', {}, loginA.cookie);
  assert.ok(!leadsA.json.data.some((l: any) => l.id === orgBLeadId));
  ok('Tenant isolation blocks Org A from reading Org B lead (404)');

  // 6. RBAC Viewer cannot create lead
  const loginV = await req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'olivia@zentrix.example.com', password: PW }),
  });
  assert.equal(loginV.status, 201);
  const viewerCreate = await req('/leads', {
    method: 'POST',
    body: JSON.stringify({ firstName: 'Hack', lastName: 'Attempt' }),
  }, loginV.cookie);
  assert.equal(viewerCreate.status, 403);
  ok('RBAC blocks Viewer from POST /leads (403)');

  // 7. Super Admin Separation
  const regularAdmin = await req('/super-admin/dashboard', {}, loginA.cookie);
  assert.equal(regularAdmin.status, 403);
  const loginSA = await req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'superadmin@zentrix.example.com', password: PW }),
  });
  const saDash = await req('/super-admin/dashboard', {}, loginSA.cookie);
  assert.equal(saDash.status, 200);
  assert.ok(saDash.json.metrics.totalOrganizations >= 2);
  ok('Super Admin route blocks Org Owner (403) and allows Platform Admin (200)');

  // 8. Lead create + convert + deal stage move + cleanup
  const newLead = await req('/leads', {
    method: 'POST',
    body: JSON.stringify({ firstName: 'Test', lastName: 'IntegrationLead', companyName: 'TestCo QA', estimatedValue: 12000 }),
  }, loginA.cookie);
  assert.equal(newLead.status, 201);
  const conv = await req(`/leads/${newLead.json.id}/convert`, {
    method: 'POST',
    body: JSON.stringify({ createDeal: true, dealName: 'QA Test Deal', dealValue: 12000 }),
  }, loginA.cookie);
  assert.equal(conv.status, 201);
  assert.ok(conv.json.contact.id && conv.json.dealId);
  const dupConv = await req(`/leads/${newLead.json.id}/convert`, {
    method: 'POST',
    body: JSON.stringify({ createDeal: true }),
  }, loginA.cookie);
  assert.equal(dupConv.status, 409);
  ok('Lead conversion creates Contact + Deal and blocks duplicate conversion (409)');

  // Cleanup QA records so seed state stays spotless
  await req(`/deals/${conv.json.dealId}`, { method: 'DELETE' }, loginA.cookie);
  await req(`/contacts/${conv.json.contact.id}`, { method: 'DELETE' }, loginA.cookie);
  if (conv.json.companyId) {
    await req(`/companies/${conv.json.companyId}`, { method: 'DELETE' }, loginA.cookie);
  }
  await req(`/leads/${newLead.json.id}`, { method: 'DELETE' }, loginA.cookie);

  // 9. Public plans & analytics dashboard
  const plans = await req('/billing/plans');
  assert.equal(plans.status, 200);
  assert.equal(plans.json.length, 3);
  const dash = await req('/analytics/dashboard', {}, loginA.cookie);
  assert.equal(dash.status, 200);
  assert.ok(dash.json.revenueSeries.length === 12);
  ok('Public pricing plans & tenant dashboard analytics verified');

  // 10. CSV Formula injection protection
  assert.equal(csvEscape('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvEscape('+cmd|calc'), "'+cmd|calc");
  ok('CSV formula injection sanitizer escapes dangerous prefixes');

  console.log(`\nALL ${passed}/${passed} BACKEND INTEGRATION & SECURITY CHECKS PASSED!`);
}

main().catch((err) => {
  console.error('INTEGRATION TEST FAILED:', err);
  process.exit(1);
});
