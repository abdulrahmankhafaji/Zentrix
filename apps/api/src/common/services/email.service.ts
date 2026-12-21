import { Global, Injectable, Logger, Module } from '@nestjs/common';

export type EmailProvider = 'console' | 'smtp' | 'resend';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailResult {
  delivered: boolean;
  provider: EmailProvider;
  /** Why nothing was delivered (no provider configured, provider error). */
  reason?: string;
}

/**
 * Email delivery behind the EMAIL_PROVIDER switch.
 *
 *   console (default) — nothing is sent and nothing is logged that could leak a
 *                       token. Callers that need the recipient to receive a link
 *                       return it to the operator instead (invitations already do).
 *   resend            — HTTPS API, needs EMAIL_API_KEY.
 *   smtp              — SMTP relay, needs SMTP_HOST (and usually SMTP_USER/PASS).
 *
 * Failure to deliver never throws into a business flow: the caller records the
 * outcome and the product keeps working, exactly as it does with no provider.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger('Email');

  provider(): EmailProvider {
    const raw = (process.env.EMAIL_PROVIDER || 'console').toLowerCase();
    return raw === 'smtp' || raw === 'resend' ? raw : 'console';
  }

  isConfigured(): boolean {
    const provider = this.provider();
    if (provider === 'resend') return Boolean(process.env.EMAIL_API_KEY && process.env.EMAIL_FROM);
    if (provider === 'smtp') return Boolean(process.env.SMTP_HOST && process.env.EMAIL_FROM);
    return false;
  }

  private from(): string {
    return process.env.EMAIL_FROM || 'noreply@zentrixcrm.example';
  }

  async send(message: EmailMessage): Promise<EmailResult> {
    const provider = this.provider();
    if (provider === 'console') {
      // Never log the body: it can contain single-use tokens.
      this.logger.log(`Email not sent (provider=console): "${message.subject}" to ${message.to}`);
      return { delivered: false, provider, reason: 'EMAIL_PROVIDER_NOT_CONFIGURED' };
    }
    if (!this.isConfigured()) {
      this.logger.warn(`Email not sent: provider=${provider} is missing its credentials`);
      return { delivered: false, provider, reason: 'EMAIL_PROVIDER_MISCONFIGURED' };
    }
    try {
      if (provider === 'resend') await this.sendViaResend(message);
      else await this.sendViaSmtp(message);
      return { delivered: true, provider };
    } catch (err) {
      this.logger.error(`Email delivery failed via ${provider}: ${(err as Error).message}`);
      return { delivered: false, provider, reason: 'DELIVERY_FAILED' };
    }
  }

  private async sendViaResend(message: EmailMessage): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${process.env.EMAIL_API_KEY}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          from: this.from(),
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Resend responded ${res.status}: ${body.slice(0, 200)}`);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  private async sendViaSmtp(message: EmailMessage): Promise<void> {
    // Lazy require keeps the SMTP transport out of the code path entirely when the
    // provider is console or resend.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const nodemailer = require('nodemailer');
    const port = Number(process.env.SMTP_PORT || 587);
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE === 'true' || port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    await transporter.sendMail({
      from: this.from(),
      to: message.to,
      subject: message.subject,
      text: message.text,
      ...(message.html ? { html: message.html } : {}),
    });
  }
}

/* ------------------------------------------------------------------ */
/* Message builders (pure, so they can be unit tested without a server) */
/* ------------------------------------------------------------------ */

export function appUrl(): string {
  return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
}

export function buildInvitationEmail(input: {
  to: string;
  organizationName: string;
  inviterName: string;
  roleName: string;
  token: string;
  expiresAt: Date;
}): EmailMessage {
  const link = `${appUrl()}/accept-invitation?token=${input.token}`;
  const expiry = input.expiresAt.toISOString().slice(0, 10);
  return {
    to: input.to,
    subject: `${input.inviterName} invited you to ${input.organizationName} on ZENTRIX CRM`,
    text:
      `${input.inviterName} invited you to join ${input.organizationName} as ${input.roleName}.\n\n` +
      `Accept the invitation: ${link}\n\n` +
      `This link expires on ${expiry} and can only be used once.\n` +
      `If you were not expecting this invitation you can ignore this email.`,
  };
}

export function buildPasswordResetEmail(input: { to: string; token: string; expiresAt: Date }): EmailMessage {
  const link = `${appUrl()}/reset-password?token=${input.token}`;
  return {
    to: input.to,
    subject: 'Reset your ZENTRIX CRM password',
    text:
      `Use the link below to choose a new password. It expires at ${input.expiresAt.toISOString()} and works once.\n\n` +
      `${link}\n\n` +
      `If you did not request a reset, no action is needed and your password is unchanged.`,
  };
}

export function buildSecurityNoticeEmail(input: { to: string; name: string; message: string }): EmailMessage {
  return {
    to: input.to,
    subject: 'Security notice for your ZENTRIX CRM account',
    text: `Hello ${input.name},\n\n${input.message}\n\nIf this was not you, change your password and contact your administrator.`,
  };
}

@Global()
@Module({
  providers: [EmailService],
  exports: [EmailService],
})
export class EmailModule {}
