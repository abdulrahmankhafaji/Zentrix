/**
 * Vercel entry point.
 *
 * The platform calls one function per request, so the Nest application is built
 * once per warm container and reused; the Express instance it wraps is already a
 * `(req, res)` handler. Vercel's rewrite forwards the original path in a `path`
 * query parameter, which is restored here so Nest routes as it always has.
 */
import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app.setup';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let cached: Promise<Handler> | null = null;

async function build(): Promise<Handler> {
  const app = await createApp();
  await app.init();
  return app.getHttpAdapter().getInstance() as Handler;
}

export function getHandler(): Promise<Handler> {
  if (!cached) cached = build();
  return cached;
}

export default async function handler(req: IncomingMessage & { query?: any }, res: ServerResponse) {
  const server = await getHandler();
  // A rewrite to /api/index?path=leads carries the real path; anything else
  // (local `next dev` style proxying) already has the right URL.
  const raw = req.url || '/';
  if (raw.startsWith('/api/index')) {
    const query = raw.split('?')[1] || '';
    const params = new URLSearchParams(query);
    const original = params.get('path') || '';
    params.delete('path');
    const rest = params.toString();
    req.url = `/${original.replace(/^\/+/, '')}${rest ? `?${rest}` : ''}`;
  }
  return server(req, res);
}
