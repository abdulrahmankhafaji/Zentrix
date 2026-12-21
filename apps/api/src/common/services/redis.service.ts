/**
 * Optional Redis. The API must run, and the whole test suite must pass, with
 * REDIS_URL unset, so nothing here is required for boot: a missing or
 * unreachable server degrades to in-process storage and never throws.
 *
 * A tiny RESP client over node:net keeps Redis out of the dependency tree, which
 * is also why a deployment without it installs nothing extra.
 */
import { Injectable, Logger } from '@nestjs/common';
import { Socket } from 'node:net';

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

/** Minimal RESP2 client: enough for INCR, PEXPIRE, PTTL, GET, SET, DEL, PING. */
export class RespClient {
  private socket: Socket | null = null;
  private buffer = '';
  private queue: Pending[] = [];
  private connecting: Promise<void> | null = null;

  constructor(private readonly url: string, private readonly timeoutMs = 1500) {}

  private parse(input: string): { value: unknown; rest: string } | null {
    if (!input.length) return null;
    const end = input.indexOf('\r\n');
    if (end === -1) return null;
    const line = input.slice(0, end);
    const rest = input.slice(end + 2);
    const kind = line[0];
    const body = line.slice(1);
    if (kind === '+') return { value: body, rest };
    if (kind === '-') return { value: new Error(body), rest };
    if (kind === ':') return { value: Number(body), rest };
    if (kind === '$') {
      const len = Number(body);
      if (len === -1) return { value: null, rest };
      if (rest.length < len + 2) return null;
      return { value: rest.slice(0, len), rest: rest.slice(len + 2) };
    }
    if (kind === '*') {
      const count = Number(body);
      if (count === -1) return { value: null, rest };
      const items: unknown[] = [];
      let cursor = rest;
      for (let i = 0; i < count; i++) {
        const next = this.parse(cursor);
        if (!next) return null;
        items.push(next.value);
        cursor = next.rest;
      }
      return { value: items, rest: cursor };
    }
    return { value: body, rest };
  }

  private drain(): void {
    for (;;) {
      const parsed = this.parse(this.buffer);
      if (!parsed) return;
      this.buffer = parsed.rest;
      const pending = this.queue.shift();
      if (!pending) continue;
      if (parsed.value instanceof Error) pending.reject(parsed.value);
      else pending.resolve(parsed.value);
    }
  }

  connect(): Promise<void> {
    if (this.connecting) return this.connecting;
    const target = new URL(this.url);
    this.connecting = new Promise<void>((resolve, reject) => {
      const socket = new Socket();
      const fail = (err: Error) => {
        socket.destroy();
        this.socket = null;
        this.connecting = null;
        reject(err);
      };
      socket.setTimeout(this.timeoutMs, () => fail(new Error('Redis connection timed out')));
      socket.once('error', fail);
      socket.connect(Number(target.port || 6379), target.hostname, () => {
        socket.setTimeout(0);
        socket.removeListener('error', fail);
        socket.on('error', () => {
          // A later socket error fails whatever is in flight; callers fall back.
          this.socket = null;
          this.connecting = null;
          const pending = this.queue.splice(0);
          for (const p of pending) p.reject(new Error('Redis connection lost'));
        });
        socket.on('data', (chunk) => {
          this.buffer += chunk.toString('utf8');
          this.drain();
        });
        socket.on('close', () => {
          this.socket = null;
          this.connecting = null;
        });
        this.socket = socket;
        resolve();
      });
    });
    return this.connecting;
  }

  async command(...args: (string | number)[]): Promise<unknown> {
    await this.connect();
    const socket = this.socket;
    if (!socket) throw new Error('Redis is not connected');
    const payload =
      `*${args.length}\r\n` +
      args.map((a) => { const s = String(a); return `$${Buffer.byteLength(s)}\r\n${s}\r\n`; }).join('');
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Redis command timed out')), this.timeoutMs);
      this.queue.push({
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      socket.write(payload);
    });
  }

  close(): void {
    this.socket?.destroy();
    this.socket = null;
    this.connecting = null;
  }
}

export type RedisStatus = 'NOT_CONFIGURED' | 'CONNECTED' | 'UNREACHABLE';

/**
 * Process-wide handle on the optional Redis server. `status()` never throws: it
 * reports what the deployment actually has so the health endpoint can tell the
 * truth instead of assuming.
 */
@Injectable()
export class RedisService {
  private static instance: RedisService | null = null;
  /** One handle per process, shared by the throttler storage and the health check. */
  static shared(): RedisService {
    return (RedisService.instance ??= new RedisService());
  }

  private readonly logger = new Logger('Redis');
  readonly url = process.env.REDIS_URL || '';
  private client: RespClient | null = null;
  private lastStatus: RedisStatus = this.url ? 'UNREACHABLE' : 'NOT_CONFIGURED';

  get configured(): boolean {
    return Boolean(this.url);
  }

  /** The shared client, or null when Redis is not configured. */
  connection(): RespClient | null {
    if (!this.url) return null;
    if (!this.client) this.client = new RespClient(this.url);
    return this.client;
  }

  async ping(): Promise<RedisStatus> {
    if (!this.url) return (this.lastStatus = 'NOT_CONFIGURED');
    try {
      const reply = await this.connection()!.command('PING');
      this.lastStatus = String(reply).toUpperCase() === 'PONG' ? 'CONNECTED' : 'UNREACHABLE';
    } catch {
      this.lastStatus = 'UNREACHABLE';
      this.client?.close();
      this.client = null;
      this.logger.warn('Redis is configured but unreachable; falling back to in-memory state');
    }
    return this.lastStatus;
  }

  status(): RedisStatus {
    return this.lastStatus;
  }
}
