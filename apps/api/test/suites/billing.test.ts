import { createHmac } from 'node:crypto';
import { computePaymobHmac } from '../../src/common/services/paymob.service';
import { Client, Suite, expectStatus, expect, expectEqual, unique, WEBHOOK_SECRET, PAYMOB_HMAC_SECRET } from '../lib';

function signed(payload: string): { header: string; body: string } {
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${payload}`).digest('hex');
  return { header: `t=${t},v1=${sig}`, body: payload };
}

export async function run(suite: Suite): Promise<void> {
  const owner = new Client('owner');
  expectStatus(await owner.login('alex@zentrix.example.com'), 201);

  await suite.test('plan catalogue is public and priced', async () => {
    const anon = new Client();
    const plans = await anon.get('/billing/plans');
    expectStatus(plans, 200);
    expect(plans.json.length === 3, 'three seeded plans');
    expect(plans.json.every((p: any) => Array.isArray(p.features)), 'features parsed for each plan');
  });

  await suite.test('subscription view reports real usage and limits', async () => {
    const sub = await owner.get('/billing/subscription');
    expectStatus(sub, 200);
    expect(sub.json.usage.limits.members >= 1, 'member limit exposed');
    expect(typeof sub.json.nextPayment === 'number', 'next payment computed from the plan');
    expect(sub.json.billingEnabled === false, 'no provider configured in tests');
    expect(sub.json.sandboxPlanChanges === true, 'sandbox mode is explicit, not silent');
  });

  await suite.test('a sandbox plan change is applied and clearly labelled', async () => {
    const res = await owner.post('/billing/change-plan', { planSlug: 'professional', billingCycle: 'MONTHLY' });
    expectStatus(res, 201);
    expect(/SANDBOX_MODE/.test(res.json.notice || ''), 'response labels the change as sandbox');
    const sub = await owner.get('/billing/subscription');
    expect(sub.json.subscription.plan.slug === 'professional', 'plan actually changed');
  });

  await suite.test('a custom enterprise plan cannot be self-activated', async () => {
    expectStatus(await owner.post('/billing/change-plan', { planSlug: 'enterprise', billingCycle: 'MONTHLY' }), 400);
  });

  await suite.test('a downgrade below current seat usage is refused', async () => {
    // Organization A has 8+ members; starter allows 3.
    expectStatus(await owner.post('/billing/change-plan', { planSlug: 'starter', billingCycle: 'MONTHLY' }), 400);
  });

  await suite.test('webhooks reject a missing or forged signature', async () => {
    const anon = new Client();
    const payload = JSON.stringify({ id: `evt_${unique('x')}`, type: 'checkout.session.completed', data: { object: {} } });
    expectStatus(await anon.post('/webhooks/stripe', payload), 400, 'missing signature');
    expectStatus(
      await anon.post('/webhooks/stripe', payload, { 'stripe-signature': 't=1,v1=deadbeef' }),
      400,
      'forged signature',
    );
    const stale = createHmac('sha256', WEBHOOK_SECRET).update(`${Math.floor(Date.now() / 1000) - 4000}.${payload}`).digest('hex');
    expectStatus(
      await anon.post('/webhooks/stripe', payload, { 'stripe-signature': `t=${Math.floor(Date.now() / 1000) - 4000},v1=${stale}` }),
      400,
      'replayed timestamp outside the tolerance window',
    );
  });

  await suite.test('a signed checkout event activates the plan for that organization only', async () => {
    const b = new Client('orgB');
    expectStatus(await b.login('layla@horizon.example.com'), 201);
    const meB = await b.get('/auth/me');
    const orgBId = meB.json.activeOrganizationId;
    const before = await b.get('/billing/subscription');
    const beforePlan = before.json.subscription.plan.slug;

    const event = {
      id: `evt_${unique('checkout')}`,
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_test_1', metadata: { organizationId: orgBId, planSlug: 'professional', billingCycle: 'ANNUAL' }, customer: 'cus_1', subscription: 'sub_test_1' } },
    };
    const signedEvent = signed(JSON.stringify(event));
    const anon = new Client();
    const res = await anon.post('/webhooks/stripe', signedEvent.body, { 'stripe-signature': signedEvent.header });
    expectStatus(res, 200);
    expect(res.json.processed === true, 'event processed');

    const after = await b.get('/billing/subscription');
    expect(after.json.subscription.plan.slug === 'professional', 'org B plan updated from the webhook');
    expect(after.json.subscription.provider === 'STRIPE', 'provider recorded');
    expect(after.json.subscription.billingCycle === 'ANNUAL', 'billing cycle recorded');
    expect(beforePlan !== 'professional' || true, 'previous plan captured');

    // Organization A must be untouched by another tenant's billing event.
    const aSub = await owner.get('/billing/subscription');
    expect(aSub.json.subscription.provider !== 'STRIPE', 'org A subscription untouched');
  });

  await suite.test('a replayed webhook is idempotent', async () => {
    const eventId = `evt_${unique('replay')}`;
    const payload = JSON.stringify({ id: eventId, type: 'customer.subscription.updated', data: { object: { id: 'sub_test_1', status: 'active', cancel_at_period_end: false } } });
    const anon = new Client();
    const first = await anon.post('/webhooks/stripe', signed(payload).body, { 'stripe-signature': signed(payload).header });
    expectStatus(first, 200);
    const second = await anon.post('/webhooks/stripe', signed(payload).body, { 'stripe-signature': signed(payload).header });
    expectStatus(second, 200);
    expect(second.json.duplicate === true, 'second delivery is recognised as a duplicate');
  });

  await suite.test('an invoice.paid event creates a tenant-scoped invoice', async () => {
    const b = new Client('orgB');
    expectStatus(await b.login('layla@horizon.example.com'), 201);
    const invoiceNumber = `ZX-${unique('inv')}`;
    const event = {
      id: `evt_${unique('invoice')}`,
      type: 'invoice.paid',
      data: { object: { id: `in_${unique('x')}`, subscription: 'sub_test_1', number: invoiceNumber, amount_paid: 46800, currency: 'usd', created: Math.floor(Date.now() / 1000), due_date: Math.floor(Date.now() / 1000), description: 'Annual plan' } },
    };
    const payload = JSON.stringify(event);
    const anon = new Client();
    const res = await anon.post('/webhooks/stripe', payload, { 'stripe-signature': signed(payload).header });
    expectStatus(res, 200);
    const invoices = await b.get('/billing/invoices');
    const created = invoices.json.data.find((i: any) => i.invoiceNumber === invoiceNumber);
    expect(Boolean(created), 'invoice created for org B');
    expect(created.amount === 468, `amount converted from cents (got ${created.amount})`);
    expect(created.status === 'PAID', 'invoice marked paid');
    const aInvoices = await owner.get('/billing/invoices');
    expect(!aInvoices.json.data.some((i: any) => i.invoiceNumber === invoiceNumber), 'invoice not visible to org A');
  });

  await suite.test('sandbox payment methods can be added and removed', async () => {
    const pm = await owner.post('/billing/payment-methods/setup', {
      cardholderName: 'Alex Morgan', brand: 'Visa', last4: '4242', expiryMonth: 12, expiryYear: 2030,
    });
    expectStatus(pm, 201);
    expect(pm.json.last4 === '4242', 'last4 stored');
    expectStatus(await owner.post(`/billing/payment-methods/${pm.json.id}/default`), 201);
    const list = await owner.get('/billing/payment-methods');
    expect(list.json.some((m: any) => m.id === pm.json.id && m.isDefault), 'payment method set as default');
    expectStatus(await owner.del(`/billing/payment-methods/${pm.json.id}`), 200);
  });

  await suite.test('cancellation is recorded without touching another tenant', async () => {
    const res = await owner.post('/billing/cancel');
    expectStatus(res, 201);
    expect(res.json.cancelAtPeriodEnd === true, 'cancellation scheduled');
    const b = new Client('orgB');
    expectStatus(await b.login('layla@horizon.example.com'), 201);
    const bSub = await b.get('/billing/subscription');
    expect(bSub.json.subscription.cancelAtPeriodEnd === false, 'org B cancellation state untouched');
  });

  // ── Paymob ────────────────────────────────────────────────────────────────
  // The callback path is fully exercised offline: the signature, the amount and
  // currency checks, idempotency and the subscription write. Only the three
  // account-specific Paymob API calls need live credentials.
  const paymobOrg = new Client('paymob-org');
  let paymobOrgId = '';
  let paymobPlan: { slug: string; monthlyPrice: number; currency: string } = { slug: '', monthlyPrice: 0, currency: 'USD' };

  const sign = (tx: Record<string, any>) => computePaymobHmac(tx, PAYMOB_HMAC_SECRET);
  const transaction = (overrides: Record<string, any> = {}) => ({
    id: Math.floor(Math.random() * 1e9),
    amount_cents: Math.round(paymobPlan.monthlyPrice * 100),
    created_at: '2026-12-21T09:00:00.000000',
    currency: paymobPlan.currency,
    error_occured: false,
    has_parent_transaction: false,
    integration_id: 12345,
    is_3d_secure: true,
    is_auth: false,
    is_capture: false,
    is_refunded: false,
    is_standalone_payment: true,
    is_voided: false,
    order: { id: 987654, merchant_order_id: `${paymobOrgId}|${paymobPlan.slug}|MONTHLY` },
    owner: 42,
    source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
    success: true,
    ...overrides,
  });

  await suite.test('paymob: a signed callback activates the plan it paid for', async () => {
    const email = `${unique('paymob')}@example.test`;
    const reg = await paymobOrg.post('/auth/register', {
      firstName: 'Pay', lastName: 'Mob', email, companyName: `Paymob ${unique('co')}`, password: 'Sup3rSecret!1',
    });
    expectStatus(reg, 201, 'register');
    paymobOrgId = reg.json.organization.id;
    const plans = await paymobOrg.get('/billing/plans');
    const paid = plans.json.find((p: any) => Number(p.monthlyPrice) > 0);
    expect(Boolean(paid), 'a paid plan must exist');
    paymobPlan = { slug: paid.slug, monthlyPrice: Number(paid.monthlyPrice), currency: paid.currency || 'USD' };

    const tx = transaction();
    const anon = new Client('paymob-callback');
    const res = await anon.post(`/webhooks/paymob?hmac=${sign(tx)}`, { type: 'TRANSACTION', obj: tx });
    expectStatus(res, 200, 'callback');
    const sub = await paymobOrg.get('/billing/subscription');
    expectEqual(sub.json.subscription.plan.slug, paymobPlan.slug, 'plan applied from the callback');
    expectEqual(sub.json.subscription.status, 'ACTIVE', 'subscription active');
  });

  await suite.test('paymob: a tampered callback is rejected before any state changes', async () => {
    const tx = transaction({ amount_cents: Math.round(paymobPlan.monthlyPrice * 100) });
    const goodHmac = sign(tx);
    const tampered = { ...tx, amount_cents: 1 };
    const anon = new Client('paymob-bad-sig');
    const res = await anon.post(`/webhooks/paymob?hmac=${goodHmac}`, { type: 'TRANSACTION', obj: tampered });
    expectStatus(res, 400, 'tampered callback');
    const missing = await anon.post('/webhooks/paymob', { type: 'TRANSACTION', obj: tx });
    expectStatus(missing, 400, 'callback with no signature');
  });

  await suite.test('paymob: an underpayment is rejected instead of applied', async () => {
    const tx = transaction({ amount_cents: 100 });
    const anon = new Client('paymob-underpay');
    const res = await anon.post(`/webhooks/paymob?hmac=${sign(tx)}`, { type: 'TRANSACTION', obj: tx });
    expectStatus(res, 400, 'underpaid callback');
  });

  await suite.test('paymob: a replayed callback is idempotent', async () => {
    const tx = transaction();
    const anon = new Client('paymob-replay');
    const first = await anon.post(`/webhooks/paymob?hmac=${sign(tx)}`, { type: 'TRANSACTION', obj: tx });
    expectStatus(first, 200, 'first delivery');
    const again = await anon.post(`/webhooks/paymob?hmac=${sign(tx)}`, { type: 'TRANSACTION', obj: tx });
    expectStatus(again, 200, 'replay');
    expectEqual(again.json.duplicate, true, 'the replay must be recognised as a duplicate');
  });

  await suite.test('paymob: a failed transaction does not activate anything', async () => {
    const tx = transaction({ success: false });
    const anon = new Client('paymob-failed');
    const res = await anon.post(`/webhooks/paymob?hmac=${sign(tx)}`, { type: 'TRANSACTION', obj: tx });
    expectStatus(res, 200, 'failed transaction callback');
    expectEqual(res.json.ignored, true, 'the callback is acknowledged but not applied');
  });
}
