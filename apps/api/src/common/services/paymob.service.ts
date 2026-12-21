/**
 * Paymob (Egypt) payment provider, kept behind the same shape as the Stripe
 * implementation: create a hosted payment link, and verify a callback before any
 * state is touched.
 *
 * Implemented with fetch and node:crypto only, so nothing here adds a dependency
 * that cannot be installed or tested. The HMAC and callback handling are fully
 * testable offline; the three account-specific API calls need live Paymob
 * credentials and are therefore only exercised against the real service.
 */
import { BadRequestException, Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * The callback fields Paymob concatenates (in this exact order) before signing.
 * Source: Paymob "HMAC calculation" for the TRANSACTION callback.
 */
export const PAYMOB_HMAC_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success',
] as const;

function readPath(obj: Record<string, any>, path: string): string {
  const value = path.split('.').reduce<any>((acc, key) => (acc == null ? undefined : acc[key]), obj);
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

/** The exact string Paymob signs, in Paymob's field order. */
export function paymobHmacString(transaction: Record<string, any>): string {
  return PAYMOB_HMAC_FIELDS.map((f) => readPath(transaction, f)).join('');
}

export function computePaymobHmac(transaction: Record<string, any>, secret: string): string {
  return createHmac('sha512', secret).update(paymobHmacString(transaction)).digest('hex');
}

/** Constant-time comparison; a missing or malformed value is simply false. */
export function verifyPaymobHmac(transaction: Record<string, any>, provided: string | undefined, secret: string): boolean {
  if (!secret || !provided) return false;
  const expected = Buffer.from(computePaymobHmac(transaction, secret), 'utf8');
  const given = Buffer.from(provided.trim().toLowerCase(), 'utf8');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export interface PaymobLinkRequest {
  organizationId: string;
  planSlug: string;
  billingCycle: 'MONTHLY' | 'ANNUAL';
  amountCents: number;
  currency: string;
  customerEmail?: string;
}

export interface PaymobLink {
  url: string;
  orderId: string;
  /** Paymob echoes this back on the order, which is how the callback finds the org. */
  merchantOrderId: string;
}

@Injectable()
export class PaymobProviderService {
  private readonly apiKey = process.env.PAYMOB_API_KEY || '';
  private readonly hmacSecret = process.env.PAYMOB_HMAC_SECRET || '';
  private readonly integrationId = process.env.PAYMOB_INTEGRATION_ID || '';
  private readonly iframeId = process.env.PAYMOB_IFRAME_ID || '';
  private readonly baseUrl = process.env.PAYMOB_BASE_URL || 'https://accept.paymob.com';

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.integrationId && this.iframeId);
  }

  hasHmacSecret(): boolean {
    return Boolean(this.hmacSecret);
  }

  /** `org|plan|cycle`, carried on the order so the callback needs no server state. */
  static merchantOrderId(organizationId: string, planSlug: string, cycle: 'MONTHLY' | 'ANNUAL'): string {
    return `${organizationId}|${planSlug}|${cycle}`;
  }

  static parseMerchantOrderId(value: string | undefined): { organizationId: string; planSlug: string; billingCycle: 'MONTHLY' | 'ANNUAL' } | null {
    if (!value) return null;
    const [organizationId, planSlug, cycle] = value.split('|');
    if (!organizationId || !planSlug) return null;
    return { organizationId, planSlug, billingCycle: cycle === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY' };
  }

  verifyCallback(transaction: Record<string, any>, provided: string | undefined): boolean {
    return verifyPaymobHmac(transaction, provided, this.hmacSecret);
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new BadRequestException(`Paymob ${path} failed (${res.status}): ${text.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }

  /**
   * Auth token → order → payment key, then the iframe URL the customer pays in.
   * Only called when PAYMOB_API_KEY/INTEGRATION_ID/IFRAME_ID are all present.
   */
  async createPaymentLink(req: PaymobLinkRequest): Promise<PaymobLink> {
    if (!this.isConfigured()) {
      throw new BadRequestException('No payment provider is configured on this deployment.');
    }
    const auth = await this.post<{ token: string }>('/api/auth/tokens', { api_key: this.apiKey });
    const merchantOrderId = PaymobProviderService.merchantOrderId(req.organizationId, req.planSlug, req.billingCycle);
    const order = await this.post<{ id: number }>('/api/ecommerce/orders', {
      auth_token: auth.token,
      delivery_needed: false,
      amount_cents: req.amountCents,
      currency: req.currency,
      merchant_order_id: merchantOrderId,
      items: [],
    });
    const paymentKey = await this.post<{ token: string }>('/api/acceptance/payment_keys', {
      auth_token: auth.token,
      amount_cents: req.amountCents,
      expiration: 3600,
      order_id: order.id,
      currency: req.currency,
      integration_id: Number(this.integrationId),
      billing_data: {
        email: req.customerEmail || 'customer@example.com',
        first_name: 'ZENTRIX',
        last_name: 'Customer',
        phone_number: '+201000000000',
        country: 'EG',
        city: 'Cairo',
        street: 'NA',
        building: 'NA',
        floor: 'NA',
        apartment: 'NA',
        state: 'NA',
      },
    });
    return {
      url: `${this.baseUrl}/api/acceptance/iframes/${this.iframeId}?payment_token=${paymentKey.token}`,
      orderId: String(order.id),
      merchantOrderId,
    };
  }
}
