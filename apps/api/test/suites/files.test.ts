import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client, Suite, expectStatus, expect, expectEqual, unique } from '../lib';

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2048, 0x41), Buffer.from('\n%%EOF')]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(512, 0x01)]);
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(512, 0x00)]);

function storageFiles(): string[] {
  const root = process.env.STORAGE_LOCAL_DIR || join(process.cwd(), 'storage', 'uploads');
  if (!existsSync(root)) return [];
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(full);
    }
  };
  walk(root);
  return out;
}

export async function run(suite: Suite): Promise<void> {
  const owner = new Client('owner');
  const other = new Client('orgB');
  expectStatus(await owner.login('alex@zentrix.example.com'), 201);
  expectStatus(await other.login('layla@horizon.example.com'), 201);

  const deal = await owner.post('/deals', { name: `Attachment Deal ${unique('d')}` });
  expectStatus(deal, 201);
  const dealId = deal.json.id;

  let fileId = '';
  let pngId = '';

  await suite.test('a valid file uploads and is listed on its deal', async () => {
    const res = await owner.upload(`/deals/${dealId}/attachments`, PDF, 'Contract 2026.pdf');
    expectStatus(res, 201);
    fileId = res.json.id;
    expect(res.json.mimeType === 'application/pdf', 'content type sniffed from bytes');
    expect(res.json.size === PDF.length, 'size recorded');
    const detail = await owner.get(`/deals/${dealId}`);
    expectStatus(detail, 200);
    expect(detail.json.attachments.some((a: any) => a.fileAssetId === fileId), 'attachment appears on the deal');
  });

  await suite.test('the owner downloads the exact bytes with safe headers', async () => {
    const res = await owner.get(`/files/${fileId}`);
    expectStatus(res, 200);
    expect(res.text.includes('%PDF-1.7'), 'body is the stored content');
    expect((res.headers.get('content-type') || '').includes('application/pdf'), 'content type preserved');
    expect((res.headers.get('x-content-type-options') || '') === 'nosniff', 'nosniff header');
    expect((res.headers.get('cache-control') || '').includes('no-store'), 'private, no-store');
    expect((res.headers.get('content-disposition') || '').includes('attachment'), 'forced download');
  });

  await suite.test('another organization cannot download the file by id (tenant check)', async () => {
    // This is the test that fails if the organizationId filter is removed from
    // FilesService.download: it must be 404, not 200 and not 403.
    const res = await other.get(`/files/${fileId}`);
    expectStatus(res, 404, 'foreign file id');
    expect(!res.text.includes('%PDF'), 'no file bytes leak in the error response');
  });

  await suite.test('a guessed or deleted file id is indistinguishable from a foreign one', async () => {
    expectStatus(await owner.get('/files/clnonexistent00000000000000'), 404, 'random id');
    expectStatus(await owner.get('/files/../../etc/passwd'), 404, 'traversal attempt');
  });

  await suite.test('file type is decided by content, not by the name or header', async () => {
    const res = await owner.upload(`/deals/${dealId}/attachments`, EXE, 'invoice.pdf');
    expectStatus(res, 400, 'executable disguised as a PDF');
    const empty = await owner.upload(`/deals/${dealId}/attachments`, Buffer.alloc(0), 'empty.pdf');
    expectStatus(empty, 400, 'empty file');
  });

  await suite.test('the stored name cannot escape the storage root', async () => {
    const res = await owner.upload(`/deals/${dealId}/attachments`, PNG, '../../etc/passwd.png');
    expectStatus(res, 201);
    pngId = res.json.id;
    expect(!res.json.fileName.includes('/') && !res.json.fileName.includes('..'), `sanitised name: ${res.json.fileName}`);
    const all = storageFiles();
    expect(all.every((f) => !f.includes('..')), 'no stored path contains ..');
  });

  await suite.test('uploads are capped by size', async () => {
    const limit = Number(process.env.MAX_UPLOAD_BYTES || 10 * 1024 * 1024);
    const big = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(limit + 1024, 0x41)]);
    const res = await owner.upload(`/deals/${dealId}/attachments`, big, 'big.pdf');
    expectStatus(res, [400, 413], 'oversized upload');
  });

  await suite.test('a foreign deal id is rejected on upload', async () => {
    const foreignDeal = await other.post('/deals', { name: 'Other tenant deal' });
    expectStatus(foreignDeal, 201);
    const res = await owner.upload(`/deals/${foreignDeal.json.id}/attachments`, PDF, 'x.pdf');
    expectStatus(res, 404, 'upload to a foreign deal');
    expectStatus(await other.del(`/deals/${foreignDeal.json.id}`), 200);
  });

  await suite.test('deleting a file removes the row and the stored object', async () => {
    const before = storageFiles().length;
    expectStatus(await owner.del(`/files/${pngId}`), 200);
    expectStatus(await owner.get(`/files/${pngId}`), 404, 'row gone');
    const after = storageFiles().length;
    expect(after === before - 1, `storage object removed (${before} -> ${after})`);
    const detail = await owner.get(`/deals/${dealId}`);
    expect(!detail.json.attachments.some((a: any) => a.fileAssetId === pngId), 'deal no longer lists it');
  });

  await suite.test('deleting the owning deal cleans up its attachments', async () => {
    const second = await owner.upload(`/deals/${dealId}/attachments`, PDF, 'second.pdf');
    expectStatus(second, 201);
    const filesBefore = storageFiles().length;
    expectStatus(await owner.del(`/deals/${dealId}`), 200);
    expectStatus(await owner.get(`/files/${fileId}`), 404, 'first attachment gone with the deal');
    expectStatus(await owner.get(`/files/${second.json.id}`), 404, 'second attachment gone with the deal');
    expect(storageFiles().length === filesBefore - 2, 'both stored objects removed');
  });

  await suite.test('a viewer can read files but not upload or delete', async () => {
    const viewer = new Client('viewer');
    expectStatus(await viewer.login('olivia@zentrix.example.com'), 201);
    const d = await owner.post('/deals', { name: `Viewer Deal ${unique('v')}` });
    const up = await owner.upload(`/deals/${d.json.id}/attachments`, PDF, 'viewer.pdf');
    expectStatus(up, 201);
    expectStatus(await viewer.get(`/files/${up.json.id}`), 200, 'viewer can download');
    expectStatus(await viewer.upload(`/deals/${d.json.id}/attachments`, PDF, 'nope.pdf'), 403, 'viewer cannot upload');
    expectStatus(await viewer.del(`/files/${up.json.id}`), 403, 'viewer cannot delete');
    expectStatus(await owner.del(`/deals/${d.json.id}`), 200);
  });

  // ── Malware scanning ──────────────────────────────────────────────────────
  // The scanner client is the production clamd client, talking INSTREAM to the
  // daemon the runner started. Only the signature database is fake.
  // The deal used above is deleted by the cleanup test, so the scanning tests
  // get their own.
  const scanDeal = await owner.post('/deals', { name: `Scan Deal ${unique('s')}` });
  expectStatus(scanDeal, 201, 'scan deal');
  const scanDealId = scanDeal.json.id;

  await suite.test('a file the scanner flags is rejected, never attached and cannot be downloaded', async () => {
    const eicar = Buffer.concat([
      Buffer.from('%PDF-1.7\n'),
      Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'),
      Buffer.alloc(256, 0x41),
      Buffer.from('\n%%EOF'),
    ]);
    const res = await owner.upload(`/deals/${scanDealId}/attachments`, eicar, 'invoice.pdf');
    expectStatus(res, 422, 'infected upload');
    expectEqual(res.json.code, 'FILE_INFECTED', 'the response names the scanner rejection');
    const quarantineId = String(res.json.message).match(/quarantine id ([A-Za-z0-9_-]+)/)?.[1] || '';
    expect(Boolean(quarantineId), 'the quarantine id is reported so it can be traced');

    // The quarantined record exists but resolves to 404 on download, even for
    // the tenant that uploaded it.
    expectStatus(await owner.get(`/files/${quarantineId}`), 404, 'download of a quarantined file');

    // And it is not attached to the deal.
    const dealAfter = await owner.get(`/deals/${scanDealId}`);
    const names = (dealAfter.json.attachments || []).map((a: any) => a.fileName);
    expect(!names.includes('invoice.pdf'), `quarantined file must not be attached (got ${names.join(', ')})`);
  });

  await suite.test('a clean file is marked CLEAN by the scanner and downloads normally', async () => {
    const res = await owner.upload(`/deals/${scanDealId}/attachments`, PDF, 'scanned-ok.pdf');
    expectStatus(res, 201, 'clean upload');
    expectEqual(res.json.scanStatus, 'CLEAN', 'the scan verdict is reported on the upload');
    expectStatus(await owner.get(`/files/${res.json.id}`), 200, 'download of a scanned file');
  });

  await suite.test('health reports the malware scanner that is actually running', async () => {
    const health = await new Client('health-scan').get('/health');
    expectStatus(health, 200, 'health');
    expectEqual(health.json.malwareScanner.scanner, 'clamd', 'the configured scanner is reported');
    expectEqual(health.json.malwareScanner.configured, true, 'and that it is configured');
  });
}
