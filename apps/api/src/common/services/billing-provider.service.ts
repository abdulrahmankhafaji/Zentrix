import { BadGatewayException, BadRequestException, Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';

export interface CheckoutRequest {
  organizationId: string;
  planSlug: string;
  billingCycle: 'MONTHLY' | 'ANNUAL';
  customerEmail?: string;
  successUrl: string;
  cancelUrl: string;
}

export interface VerifiedWebhook {
  id: string;
  type: string;
  data: { object: Record<string, any> };
}

/**
 * Minimal Stripe client implemented with fetch, so the API does not depend on
 * the Stripe SDK. Only two operations are needed: create a Checkout Session and
 * verify a webhook signature.
 *
 * Nothing here is called unless PAYMENT_PROVIDER=stripe and STRIPE_SECRET_KEY is
 * set; the rest of the application keeps paid features locked when the provider
 * is absent instead of pretending a payment happened.
 */
@Injectable()
export class BillingProviderService {
  private readonly secretKey = process.env.STRIPE_SECRET_KEY || '';
  private readonly webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || '';
  private readonly apiBase = 'https://api.stripe.com/v1';

  isStripeConfigured(): boolean {
    return Boolean(this.secretKey);
  }

  /**
   * Sandbox plan switching is allowed only when explicitly enabled, and never
   * in production unless the operator turns it on deliberately.
   */
  sandboxPlanChangesAllowed(): boolean {
    const flag = (process.env.BILLING_SANDBOX_MODE || '').toLowerCase();
    if (flag === 'true') return true;
    if (flag === 'false') return false;
    return (process.env.NODE_ENV || 'development') !== 'production';
  }

  priceIdFor(planSlug: string, cycle: 'MONTHLY' | 'ANNUAL'): string | null {
    const key = `STRIPE_PRICE_${planSlug.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_${cycle}`;
    return process.env[key] || null;
  }

  async createCheckoutSession(req: CheckoutRequest): Promise<{ id: string; url: string }> {
    if (!this.isStripeConfigured()) {
      throw new BadRequestException('No payment provider is configured on this deployment.');
    }
    const priceId = this.priceIdFor(req.planSlug, req.billingCycle);
    if (!priceId) {
      throw new BadRequestException(
        `No Stripe price id is configured for the ${req.planSlug} plan (${req.billingCycle}). ` +
          'Set STRIPE_PRICE_<PLAN>_<CYCLE> before enabling paid upgrades.',
      );
    }

    const body = new URLSearchParams();
    body.set('mode', 'subscription');
    body.set('line_items[0][price]', priceId);
    body.set('line_items[0][quantity]', '1');
    body.set('success_url', req.successUrl);
    body.set('cancel_url', req.cancelUrl);
    body.set('client_reference_id', req.organizationId);
    body.set('metadata[organizationId]', req.organizationId);
    body.set('metadata[planSlug]', req.planSlug);
    body.set('metadata[billingCycle]', req.billingCycle);
    if (req.customerEmail) body.set('customer_email', req.customerEmail);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(`${this.apiBase}/checkout/sessions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.secretKey}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body,
        signal: controller.signal,
      });
      const json: any = await res.json().catch(() => null);
      if (!res.ok || !json?.id || !json?.url) {
        // Provider messages can contain the price id but never the secret key.
        throw new BadGatewayException(
          `Payment provider rejected the checkout request (${res.status}): ${json?.error?.message || 'unknown error'}`,
        );
      }
      return { id: json.id, url: json.url };
    } catch (err) {
      if (err instanceof BadGatewayException) throw err;
      throw new BadGatewayException('Could not reach the payment provider. Try again later.');
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Verify a Stripe webhook signature: `t=<timestamp>,v1=<hmac>` where the HMAC
   * is SHA-256 over `${timestamp}.${rawBody}`. Timestamps older than the
   * tolerance window are rejected to block replay of captured payloads.
   */
  verifyWebhookSignature(rawBody: Buffer | string, signatureHeader: string | undefined, toleranceSeconds = 300): boolean {
    if (!this.webhookSecret || !signatureHeader) return false;
    const payload = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
    const parts = signatureHeader.split(',').reduce<Record<string, string[]>>((acc, part) => {
      const [k, v] = part.split('=');
      if (!k || !v) return acc;
      acc[k.trim()] = [...(acc[k.trim()] || []), v.trim()];
      return acc;
    }, {});
    const timestamp = parts.t?.[0];
    const signatures = parts.v1 || [];
    if (!timestamp || signatures.length === 0) return false;
    const ts = Number(timestamp);
    if (!Number.isFinite(ts)) return false;
    if (Math.abs(Math.floor(Date.now() / 1000) - ts) > toleranceSeconds) return false;

    const expected = createHmac('sha256', this.webhookSecret).update(`${timestamp}.${payload}`).digest();
    return signatures.some((sig) => {
      let provided: Buffer;
      try {
        provided = Buffer.from(sig, 'hex');
      } catch {
        return false;
      }
      if (provided.length !== expected.length) return false;
      return timingSafeEqual(provided, expected);
    });
  }

  parseEvent(rawBody: Buffer | string): VerifiedWebhook {
    const payload = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
    const parsed = JSON.parse(payload);
    if (!parsed?.id || !parsed?.type) {
      throw new BadRequestException('Malformed webhook payload');
    }
    return parsed as VerifiedWebhook;
  }
}
