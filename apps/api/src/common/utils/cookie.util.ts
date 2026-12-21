import { Response } from 'express';

export const SESSION_COOKIE_NAME = 'zentrix_session';

/**
 * Session cookie settings. HttpOnly always; Secure by default in production
 * (an explicit COOKIE_SECURE=false is honoured for local http testing);
 * SameSite=Lax blocks cross-site POSTs from carrying the session.
 */
export function sessionCookieOptions(days: number) {
  return {
    httpOnly: true,
    secure:
      process.env.COOKIE_SECURE === 'true' ||
      (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false'),
    sameSite: 'lax' as const,
    path: '/',
    maxAge: days * 86400 * 1000,
    ...(process.env.COOKIE_DOMAIN ? { domain: process.env.COOKIE_DOMAIN } : {}),
  };
}

export function setSessionCookie(res: Response, token: string, days: number): void {
  res.cookie(SESSION_COOKIE_NAME, token, sessionCookieOptions(days));
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
}
