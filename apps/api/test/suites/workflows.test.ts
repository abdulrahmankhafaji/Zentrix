import { Client, Suite, expectStatus, expect, unique, DEMO_PASSWORD } from '../lib';

/** End-to-end CRM journeys against the real database. */
export async function run(suite: Suite): Promise<void> {
  const owner = new Client('owner');
  expectStatus(await owner.login('alex@zentrix.example.com'), 201);

  let leadId = '';
  let contactId = '';
  let dealId = '';

  await suite.test('lead lifecycle: create, update, duplicate guard, convert', async () => {
    const email = `${unique('lead')}@example.test`;
    const created = await owner.post('/leads', {
      firstName: 'Workflow', lastName: 'Lead', email, companyName: 'Workflow Co', estimatedValue: 15000.555,
    });
    expectStatus(created, 201);
    leadId = created.json.id;
    expect(created.json.estimatedValue === 15000.56, `money is rounded to 2dp (got ${created.json.estimatedValue})`);

    expectStatus(await owner.post('/leads', { firstName: 'Dup', lastName: 'Lead', email }), 409, 'duplicate email guard');

    const updated = await owner.patch(`/leads/${leadId}`, { status: 'QUALIFIED', score: 88 });
    expectStatus(updated, 200);
    expect(updated.json.status === 'QUALIFIED', 'status updated');
    expectStatus(await owner.patch(`/leads/${leadId}`, { status: 'NOT_A_STATUS' }), 400, 'invalid status rejected');

    const converted = await owner.post(`/leads/${leadId}/convert`, { createDeal: true, dealName: 'Workflow Deal', dealValue: 15000.555 });
    expectStatus(converted, 201);
    contactId = converted.json.contact.id;
    dealId = converted.json.dealId;
    expect(Boolean(contactId && dealId), 'conversion creates a contact and a deal');
    expectStatus(await owner.post(`/leads/${leadId}/convert`, {}), 409, 'double conversion blocked');

    const lead = await owner.get(`/leads/${leadId}`);
    expect(lead.json.status === 'CONVERTED', 'lead marked converted');
    expect(Boolean(lead.json.convertedContactId), 'conversion link stored');
  });

  await suite.test('deal moves through stages and closes as won', async () => {
    const pipelines = await owner.get('/pipelines');
    const pipeline = pipelines.json[0];
    const stages = pipeline.stages;
    const contacted = stages.find((s: any) => s.slug === 'contacted');
    const moved = await owner.post(`/deals/${dealId}/move-stage`, { stageId: contacted.id });
    expectStatus(moved, 201);
    expect(moved.json.stageId === contacted.id, 'stage updated');
    expect(moved.json.status === 'OPEN', 'moving to an open stage keeps status OPEN');

    const won = await owner.post(`/deals/${dealId}/mark-won`);
    expectStatus(won, 201);
    expect(won.json.status === 'WON', 'deal marked won');
    expect(won.json.probability === 100, 'won deal has 100% probability');
    expect(Boolean(won.json.wonAt), 'won timestamp recorded');

    const lostThenWon = await owner.post(`/deals/${dealId}/mark-lost`, { reason: 'probe' });
    expectStatus(lostThenWon, 201);
    expect(lostThenWon.json.status === 'LOST', 'deal marked lost');
    expectStatus(await owner.post(`/deals/${dealId}/mark-won`), 201, 'reopening as won');
    const after = await owner.get(`/deals/${dealId}`);
    expect(after.json.lostAt === null, 'lostAt cleared when the deal is won again');
  });

  await suite.test('a foreign stage cannot be used to move a deal', async () => {
    const b = new Client('orgB');
    expectStatus(await b.login('layla@horizon.example.com'), 201);
    const pipelinesB = await b.get('/pipelines');
    const stageB = pipelinesB.json[0].stages[0];
    expectStatus(await owner.post(`/deals/${dealId}/move-stage`, { stageId: stageB.id }), 404);
  });

  await suite.test('task lifecycle including overdue detection', async () => {
    const past = new Date(Date.now() - 3 * 86400_000).toISOString();
    const task = await owner.post('/tasks', { title: 'Overdue probe', dueAt: past, relatedDealId: dealId });
    expectStatus(task, 201);
    const list = await owner.get('/tasks?status=OVERDUE');
    expectStatus(list, 200);
    expect(list.json.data.some((t: any) => t.id === task.json.id), 'overdue filter finds the task');
    expect(list.json.data.find((t: any) => t.id === task.json.id).isOverdue === true, 'task is flagged overdue');
    expect(list.json.meta.metrics.overdue >= 1, 'overdue metric counts it');

    const done = await owner.post(`/tasks/${task.json.id}/complete`);
    expectStatus(done, 201);
    expect(done.json.status === 'COMPLETED', 'task completed');
    expect(Boolean(done.json.completedAt), 'completion timestamp set');
    const reopened = await owner.post(`/tasks/${task.json.id}/complete`);
    expect(reopened.json.status === 'PENDING' && reopened.json.completedAt === null, 'reopening clears completion');
    expectStatus(await owner.del(`/tasks/${task.json.id}`), 200);
  });

  await suite.test('assignment produces a notification the recipient can read', async () => {
    const members = await owner.get('/team/members');
    const sarah = members.json.data.find((m: any) => m.email === 'sarah@zentrix.example.com');
    const lead = await owner.post('/leads', { firstName: 'Notify', lastName: 'Target', ownerId: sarah.userId });
    expectStatus(lead, 201);
    const sarahClient = new Client('sarah');
    expectStatus(await sarahClient.login('sarah@zentrix.example.com'), 201);
    const notes = await sarahClient.get('/notifications');
    expectStatus(notes, 200);
    const note = notes.json.data.find((n: any) => n.entityId === lead.json.id);
    expect(Boolean(note), 'assignee received a notification for the lead');
    expect(note.readAt === null, 'notification starts unread');
    const read = await sarahClient.post(`/notifications/${note.id}/read`);
    expectStatus(read, 201);
    expect(Boolean(read.json.readAt), 'notification marked read');
    expectStatus(await owner.del(`/leads/${lead.json.id}`), 200);
  });

  await suite.test('calendar rejects an event that ends before it starts', async () => {
    const start = new Date(Date.now() + 86400_000).toISOString();
    const end = new Date(Date.now()).toISOString();
    expectStatus(await owner.post('/calendar/events', { title: 'Bad event', startAt: start, endAt: end }), 400);
    expectStatus(await owner.post('/calendar/events', { title: 'Bad date', startAt: 'not-a-date', endAt: start }), 400);
  });

  await suite.test('analytics reflect the new won deal and stay internally consistent', async () => {
    const dash = await owner.get('/analytics/dashboard?range=30d');
    expectStatus(dash, 200);
    expect(dash.json.metrics.totalRevenue > 0, 'won revenue is present');
    const stageSum = dash.json.stageSummary.reduce((s: number, st: any) => s + st.count, 0);
    const deals = await owner.get('/deals?limit=1000');
    const openCount = deals.json.data.filter((d: any) => d.status === 'OPEN').length;
    expect(stageSum === deals.json.data.length, `stage summary counts all deals (${stageSum} vs ${deals.json.data.length})`);
    expect(dash.json.metrics.activeDeals === openCount, 'active deal count matches the deal list');
    const seriesTotal = dash.json.revenueSeries.reduce((s: number, m: any) => s + m.current, 0);
    expect(seriesTotal > 0, 'revenue series contains real won revenue');
    expect(dash.json.definitions?.weightedPipeline, 'metric definitions are published with the numbers');
  });

  await suite.test('search is case-insensitive on this database dialect', async () => {
    // SQLite's LIKE is case-insensitive for ASCII; PostgreSQL's LIKE is not, so the
    // API applies mode:'insensitive' on PostgreSQL only. This test guards that
    // difference: it fails on PostgreSQL if ciContains() ever stops applying it.
    const marker = `ZebraQuokka${Date.now().toString(36)}`;
    const created = await owner.post('/leads', { firstName: marker, lastName: 'CaseTest' });
    expectStatus(created, 201);
    const lower = await owner.get(`/leads?search=${marker.toLowerCase()}`);
    expectStatus(lower, 200);
    expect(
      lower.json.data.some((l: any) => l.id === created.json.id),
      `lowercase search must find "${marker}" (dialect: ${process.env.TEST_DIALECT || 'sqlite'})`,
    );
    const upper = await owner.get(`/leads?search=${marker.toUpperCase()}`);
    expectStatus(upper, 200);
    expect(upper.json.data.some((l: any) => l.id === created.json.id), 'uppercase search must find it too');
    expectStatus(await owner.del(`/leads/${created.json.id}`), 200);
  });

  await suite.test('CSV export neutralises formula injection', async () => {
    const created = await owner.post('/leads', { firstName: '=HYPERLINK("http://evil")', lastName: 'Formula' });
    expectStatus(created, 201);
    const csv = await owner.get('/leads/export');
    expectStatus(csv, 200);
    expect(csv.text.includes("'=HYPERLINK"), 'dangerous cell is prefixed with a quote');
    expect(!/(^|,)=HYPERLINK/.test(csv.text), 'no raw formula cell is exported');
    expectStatus(await owner.del(`/leads/${created.json.id}`), 200);
  });

  await suite.test('soft-deleted records disappear from reads but keep their relations', async () => {
    const company = await owner.post('/companies', { name: `Soft Delete Co ${unique('c')}` });
    expectStatus(company, 201);
    const contact = await owner.post('/contacts', { firstName: 'Soft', lastName: 'Contact', companyId: company.json.id });
    expectStatus(contact, 201);
    expectStatus(await owner.del(`/companies/${company.json.id}`), 200);
    const companies = await owner.get('/companies?search=Soft Delete Co');
    expect(!companies.json.data.some((c: any) => c.id === company.json.id), 'archived company hidden from list');
    const stillThere = await owner.get(`/contacts?search=Soft`);
    expect(stillThere.json.data.some((c: any) => c.id === contact.json.id), 'contact survives company archival');
    expectStatus(await owner.del(`/contacts/${contact.json.id}`), 200);
    const contacts = await owner.get('/contacts?search=Soft');
    expect(!contacts.json.data.some((c: any) => c.id === contact.json.id), 'deleted contact hidden from list');
  });

  await suite.test('CSV import accepts the payload shape the UI sends', async () => {
    const csv = [
      'firstName,lastName,email,companyName',
      `Imported,One,${unique('imp1')}@example.test,Import Co`,
      `Imported,Two,${unique('imp2')}@example.test,Import Co`,
      'Imported,Two,,Import Co',
    ].join('\n');
    const job = await owner.post('/data-management/imports', { entityType: 'leads', fileName: 'leads.csv', csvContent: csv });
    expectStatus(job, 201);
    expect(job.json.importedRows === 3, `three rows imported (got ${job.json.importedRows})`);
    expect(job.json.totalRows === 3, 'row count recorded');
    const history = await owner.get('/data-management/imports');
    expectStatus(history, 200);
    expect(history.json.some((j: any) => j.id === job.json.id), 'import job appears in history');
  });

  // cleanup
  await suite.test('cleanup created workflow records', async () => {
    if (dealId) expectStatus(await owner.del(`/deals/${dealId}`), 200);
    if (contactId) expectStatus(await owner.del(`/contacts/${contactId}`), 200);
    if (leadId) expectStatus(await owner.del(`/leads/${leadId}`), 200);
  });
}
