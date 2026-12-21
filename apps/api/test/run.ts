/**
 * End-to-end test orchestrator.
 *
 * Runs the same 64 tests against either database dialect:
 *
 *   npm test                       # SQLite (default): temp file, created and deleted
 *   npm run test:postgres          # PostgreSQL: creates and drops its own database
 *   TEST_DATABASE_URL=postgresql://user:pass@host:5432/postgres npm test
 *   npm test -- --database=postgresql
 *
 * The runner owns the database lifecycle, not the server: it connects to the
 * maintenance database in the URL, creates `zentrix_test_<timestamp>`, applies the
 * schema, seeds, boots the compiled API against it, runs the suites, then drops
 * the database. Nothing else on the server is touched.
 *
 * Schema application differs by dialect on purpose:
 *   - SQLite  → `prisma db push` (there is no migration history for the dev schema)
 *   - Postgres → `prisma migrate deploy` with the committed baseline migration, so
 *                the migration itself is exercised on every run.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Suite, BASE, WEBHOOK_SECRET, PAYMOB_HMAC_SECRET } from './lib';
import { run as authSuite } from './suites/auth.test';
import { run as tenantSuite } from './suites/tenant-isolation.test';
import { run as rbacSuite, runPlatformAudit } from './suites/rbac.test';
import { run as invitationSuite } from './suites/invitations.test';
import { run as workflowSuite } from './suites/workflows.test';
import { run as billingSuite } from './suites/billing.test';
import { run as limitsSuite } from './suites/limits-validation.test';
import { runUnit } from './suites/unit.test';
import { run as filesSuite } from './suites/files.test';
import { run as twoFactorSuite } from './suites/two-factor.test';

const PORT = Number(process.env.TEST_PORT || 4100);
// The API process gets the same secret the suites sign with.
process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
process.env.PAYMOB_HMAC_SECRET = PAYMOB_HMAC_SECRET;

type Dialect = 'sqlite' | 'postgresql';

function parseArgs(): { dialect: Dialect; url?: string } {
  const flag = process.argv.find((a) => a.startsWith('--database='));
  const cliDialect = flag?.split('=')[1];
  const url = process.env.TEST_DATABASE_URL || undefined;
  const fromUrl: Dialect | undefined = url?.startsWith('postgres') ? 'postgresql' : url?.startsWith('file:') ? 'sqlite' : undefined;
  const fromFlag: Dialect | undefined =
    cliDialect === 'postgres' || cliDialect === 'postgresql' ? 'postgresql' : cliDialect === 'sqlite' ? 'sqlite' : undefined;
  return { dialect: fromFlag || fromUrl || 'sqlite', url };
}

const { dialect, url: providedUrl } = parseArgs();
// Tracks the disposable PostgreSQL database so an early failure still cleans up.
let createdDatabase = false;
const pgMaintenanceUrl = dialect === 'postgresql' && providedUrl
  ? (() => { const m = new URL(providedUrl); m.pathname = '/postgres'; return m.toString(); })()
  : '';
const SQLITE_PATH = join(tmpdir(), `zentrix-test-${Date.now()}.db`);
const STORAGE_DIR = join(tmpdir(), `zentrix-test-storage-${Date.now()}`);
// The suites inspect the storage directory directly, so the runner exports it to
// its own process as well as to the API child.
process.env.STORAGE_LOCAL_DIR = STORAGE_DIR;
const TEST_DB_NAME = `zentrix_test_${Date.now()}`;

/**
 * A stand-in clamd for the upload tests. It speaks the real INSTREAM protocol,
 * so the scanner client under test is the production one: the only thing faked
 * is the malware signature database. Any payload containing the EICAR marker is
 * reported FOUND, everything else OK.
 */
function startFakeClamd(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer((socket) => {
      let buffer = Buffer.alloc(0);
      let inStream = false;
      let payload = Buffer.alloc(0);
      socket.on('error', () => undefined);
      socket.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        if (!inStream) {
          const nul = buffer.indexOf(0);
          if (nul === -1) return;
          const command = buffer.subarray(0, nul).toString('utf8').trim();
          buffer = buffer.subarray(nul + 1);
          if (command !== 'zINSTREAM') {
            socket.end('UNKNOWN COMMAND\0');
            return;
          }
          inStream = true;
        }
        for (;;) {
          if (buffer.length < 4) return;
          const length = buffer.readUInt32BE(0);
          if (buffer.length < 4 + length) return;
          const piece = buffer.subarray(4, 4 + length);
          buffer = buffer.subarray(4 + length);
          if (length === 0) {
            const infected = payload.toString('latin1').includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE');
            socket.end(infected ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
            return;
          }
          payload = Buffer.concat([payload, piece]);
        }
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve(typeof address === 'object' && address ? address.port : 0);
    });
  });
}

/** Split a PostgreSQL URL so we can create/drop the disposable database. */
function pgParts(rawUrl: string) {
  const u = new URL(rawUrl);
  const database = u.pathname.replace(/^\//, '') || 'postgres';
  const maintenance = new URL(u.toString());
  maintenance.pathname = '/postgres';
  return { database, maintenanceUrl: maintenance.toString() };
}

async function withPgClient<T>(connectionString: string, fn: (client: any) => Promise<T>): Promise<T> {
  // `pg` is a devDependency; imported lazily so the SQLite path needs nothing extra.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Client } = require('pg');
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function main() {
  if (dialect === 'postgresql' && !providedUrl) {
    throw new Error(
      'PostgreSQL mode needs a connection URL. Pass TEST_DATABASE_URL=postgresql://user:pass@host:5432/postgres ' +
        '(point it at the maintenance database; the runner creates its own test database there).',
    );
  }

  const parts = dialect === 'postgresql' ? pgParts(providedUrl!) : null;
  let databaseUrl = dialect === 'sqlite' ? `file:${SQLITE_PATH}` : '';

  if (dialect === 'postgresql' && parts) {
    console.log(`\nPostgreSQL mode — creating disposable database "${TEST_DB_NAME}"`);
    await withPgClient(parts.maintenanceUrl, async (client) => {
      await client.query(`CREATE DATABASE "${TEST_DB_NAME}"`);
    });
    createdDatabase = true;
    const created = new URL(providedUrl!);
    created.pathname = `/${TEST_DB_NAME}`;
    databaseUrl = created.toString();
  } else {
    console.log(`\nSQLite mode — disposable database at ${SQLITE_PATH}`);
  }

  const clamdPort = await startFakeClamd();
  console.log(`Fake clamd listening on 127.0.0.1:${clamdPort} (real INSTREAM protocol, EICAR signature only)`);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    API_PORT: String(PORT),
    NODE_ENV: 'development',
    CORS_ORIGINS: 'http://localhost:3000',
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    SEED_DEMO_PASSWORD: process.env.SEED_DEMO_PASSWORD || 'ZentrixDemo!2026',
    TEST_BASE_URL: `http://127.0.0.1:${PORT}/api/v1`,
    // Rate limits are deliberately high in the test environment: the suites make
    // hundreds of requests from one IP in a few seconds. Production defaults are
    // unchanged (10 logins/min, 5 registrations/min, 240 requests/min).
    THROTTLE_GLOBAL_LIMIT: '100000',
    THROTTLE_LOGIN_LIMIT: '100000',
    THROTTLE_REGISTER_LIMIT: '100000',
    THROTTLE_FORGOT_LIMIT: '100000',
    THROTTLE_RESET_LIMIT: '100000',
    THROTTLE_INVITE_LOOKUP_LIMIT: '100000',
    THROTTLE_INVITE_ACCEPT_LIMIT: '100000',
    THROTTLE_CONTACT_LIMIT: '100000',
    // Attachments: a small cap makes the size-limit test cheap, and a temp
    // storage root keeps test uploads out of the workspace.
    MAX_UPLOAD_BYTES: String(process.env.MAX_UPLOAD_BYTES || 65536),
    STORAGE_PROVIDER: 'local',
    STORAGE_LOCAL_DIR: STORAGE_DIR,
    // Uploads are scanned by the clamd client against the fake daemon above.
    MALWARE_SCANNER: 'clamd',
    CLAMAV_HOST: '127.0.0.1',
    CLAMAV_PORT: String(clamdPort),
  };

  function runStep(command: string, args: string[], label: string): void {
    const res = spawnSync(command, args, { env, stdio: 'inherit', shell: process.platform === 'win32' });
    if (res.status !== 0) throw new Error(`Command failed (${label}): ${command} ${args.join(' ')}`);
  }

  const schemaFile = dialect === 'postgresql' ? 'prisma/schema.postgresql.prisma' : 'prisma/schema.prisma';
  // The Prisma client is generated per dialect: the provider is baked into the
  // generated client, so the PostgreSQL run must generate from the PostgreSQL schema.
  console.log(`Generating Prisma client from ${schemaFile}`);
  runStep('npx', ['prisma', 'generate', '--schema', schemaFile], 'prisma generate');

  if (dialect === 'postgresql') {
    console.log('Applying committed migrations (prisma migrate deploy)');
    runStep('npx', ['prisma', 'migrate', 'deploy', '--schema', schemaFile], 'prisma migrate deploy');
  } else {
    runStep('npx', ['prisma', 'db', 'push', '--skip-generate', '--accept-data-loss'], 'prisma db push');
  }

  runStep('npx', ['ts-node', 'prisma/seed.ts'], 'seed');

  if (!existsSync('dist/src/main.js')) {
    throw new Error('dist/src/main.js is missing — run `npm run build` first');
  }

  console.log(`Starting API on port ${PORT}`);
  const server = spawn(process.execPath, ['dist/src/main.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const serverLog: string[] = [];
  server.stdout?.on('data', (d) => serverLog.push(String(d)));
  server.stderr?.on('data', (d) => serverLog.push(String(d)));

  let exitCode = 0;
  try {
    await waitForHealth();
    console.log(`API healthy (${dialect}). Base URL: ${BASE}\n`);

    const suites = [
      new Suite('Unit: parsers, money, email builders'),
      new Suite('Authentication & account management'),
      new Suite('Two-factor authentication'),
      new Suite('Multi-tenant isolation'),
      new Suite('RBAC & privilege escalation'),
      new Suite('Invitations'),
      new Suite('CRM workflows'),
      new Suite('Attachments'),
      new Suite('Billing & webhooks'),
      new Suite('Plan limits & validation'),
    ];

    await runUnit(suites[0]);
    await authSuite(suites[1]);
    await twoFactorSuite(suites[2]);
    await tenantSuite(suites[3]);
    await rbacSuite(suites[4]);
    await runPlatformAudit(suites[4]);
    await invitationSuite(suites[5]);
    await workflowSuite(suites[6]);
    await filesSuite(suites[7]);
    await billingSuite(suites[8]);
    await limitsSuite(suites[9]);

    let passed = 0;
    const failures: string[] = [];
    console.log(`\n================ SUMMARY (${dialect}) ================`);
    for (const s of suites) {
      const summary = s.summary();
      passed += summary.passed;
      failures.push(...summary.failed.map((f) => `${summary.name} :: ${f}`));
      console.log(`${summary.failed.length === 0 ? 'PASS' : 'FAIL'}  ${summary.name}: ${summary.passed} passed, ${summary.failed.length} failed`);
    }
    console.log('======================================================');
    console.log(`TOTAL (${dialect}): ${passed} passed, ${failures.length} failed`);
    if (failures.length > 0) {
      console.log('\nFailures:');
      for (const f of failures) console.log(` - ${f}`);
      exitCode = 1;
    }
  } catch (err) {
    console.error('Test run failed to start:', (err as Error).message);
    console.error(serverLog.join('').slice(-4000));
    exitCode = 1;
  } finally {
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 1500));
    if (!server.killed) server.kill('SIGKILL');

    if (dialect === 'postgresql' && parts) {
      try {
        await withPgClient(parts.maintenanceUrl, async (client) => {
          await client.query(`DROP DATABASE IF EXISTS "${TEST_DB_NAME}" WITH (FORCE)`);
        });
        console.log(`Dropped disposable database "${TEST_DB_NAME}"`);
      } catch (err) {
        console.error(`Could not drop "${TEST_DB_NAME}": ${(err as Error).message}`);
      }
    } else {
      for (const suffix of ['', '-journal', '-wal', '-shm']) {
        const path = `${SQLITE_PATH}${suffix}`;
        if (existsSync(path)) {
          try { unlinkSync(path); } catch { /* ignore */ }
        }
      }
    }

    // Leave the workspace on the development client (SQLite) regardless of mode.
    try {
      spawnSync('npx', ['prisma', 'generate', '--schema', 'prisma/schema.prisma'], { env, stdio: 'ignore' });
    } catch { /* ignore */ }
  }
  process.exit(exitCode);
}

async function waitForHealth(timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/v1/health/live`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('API did not become healthy in time');
}

main()
  .catch(async (err) => {
    console.error(err);
    if (createdDatabase) {
      try {
        await withPgClient(pgMaintenanceUrl, async (client) => {
          await client.query(`DROP DATABASE IF EXISTS "${TEST_DB_NAME}" WITH (FORCE)`);
        });
        console.log(`Dropped disposable database "${TEST_DB_NAME}" after failure`);
      } catch { /* best effort */ }
    }
    process.exit(1);
  });
