// Shared test harness: a tiny HTTP client with its own cookie jar plus a
// minimal assertion/reporting layer. No external test framework is required.
import assert from 'node:assert/strict';

export const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:4100/api/v1';
export const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'ZentrixDemo!2026';
// One constant, used by the runner (which hands it to the API process) and by the
// suites (which sign with it). Never read from the environment: a stray .env must
// not be able to make the two sides disagree.
export const WEBHOOK_SECRET = 'whsec_test_secret';
// Paymob callback signing secret, shared the same way for the same reason.
export const PAYMOB_HMAC_SECRET = 'paymob_test_hmac_secret';

export interface Result {
  status: number;
  json: any;
  text: string;
  headers: Headers;
}

export class Client {
  private cookie = '';

  constructor(private label = 'client') {}

  async request(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<Result> {
    const headers: Record<string, string> = { ...extraHeaders };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (this.cookie) headers.cookie = this.cookie;
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const first = setCookie.split(';')[0];
      if (first.includes('=') && !/=\s*;/.test(first)) this.cookie = first;
    }
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* csv or empty */ }
    return { status: res.status, json, text, headers: res.headers };
  }

  /** Raw-body upload: the API expects application/octet-stream + X-File-Name. */
  async upload(path: string, body: Buffer, fileName: string): Promise<Result> {
    const headers: Record<string, string> = {
      'content-type': 'application/octet-stream',
      'x-file-name': fileName,
    };
    if (this.cookie) headers.cookie = this.cookie;
    const res = await fetch(`${BASE}${path}`, { method: 'POST', headers, body: new Uint8Array(body) });
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* binary or empty */ }
    return { status: res.status, json, text, headers: res.headers };
  }

  get(path: string, headers: Record<string, string> = {}) { return this.request('GET', path, undefined, headers); }
  post(path: string, body?: unknown, headers: Record<string, string> = {}) { return this.request('POST', path, body, headers); }
  patch(path: string, body?: unknown) { return this.request('PATCH', path, body); }
  del(path: string) { return this.request('DELETE', path); }

  async login(email: string, password = DEMO_PASSWORD): Promise<Result> {
    return this.post('/auth/login', { email, password });
  }
}

export class Suite {
  private passed = 0;
  private failed: string[] = [];
  constructor(private name: string) {}

  async test(title: string, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
      this.passed++;
      console.log(`  PASS  ${title}`);
    } catch (err) {
      const msg = (err as Error).message;
      this.failed.push(`${title}: ${msg}`);
      console.log(`  FAIL  ${title}\n        ${msg.split('\n').join('\n        ')}`);
    }
  }

  summary(): { name: string; passed: number; failed: string[] } {
    return { name: this.name, passed: this.passed, failed: this.failed };
  }
}

export function expectStatus(res: Result, expected: number | number[], context = ''): void {
  const allowed = Array.isArray(expected) ? expected : [expected];
  if (!allowed.includes(res.status)) {
    throw new Error(
      `${context ? context + ': ' : ''}expected status ${allowed.join('/')} but got ${res.status} — ${res.text.slice(0, 300)}`,
    );
  }
}

export function expect(condition: unknown, message: string): void {
  assert.ok(condition, message);
}

export function expectEqual<T>(actual: T, expected: T, message: string): void {
  assert.deepEqual(actual, expected, `${message} (actual: ${JSON.stringify(actual)})`);
}

export const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
