import { Logger } from '@nestjs/common';

/**
 * Startup configuration validation.
 *
 * The API refuses to boot in production with a configuration that would be
 * silently insecure (insecure session cookies, wildcard CORS, demo seed data).
 * Missing optional integrations (payments, email, AI, object storage) are
 * reported as warnings because the application is designed to degrade
 * explicitly rather than pretend those features work.
 */
export function validateEnv(): { warnings: string[] } {
  const warnings: string[] = [];
  const errors: string[] = [];
  const env = process.env.NODE_ENV || 'development';
  const isProduction = env === 'production';

  if (!process.env.DATABASE_URL) {
    errors.push('DATABASE_URL is required.');
  } else if (!/^(file:|postgres(ql)?:\/\/)/.test(process.env.DATABASE_URL)) {
    errors.push('DATABASE_URL must be a sqlite file: URL or a postgresql:// URL.');
  }

  const corsOrigins = (process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
  if (isProduction && corsOrigins.length === 0) {
    errors.push('CORS_ORIGINS must list the exact browser origins allowed in production.');
  }
  if (corsOrigins.some((o) => o === '*' || o.includes('*'))) {
    errors.push('CORS_ORIGINS must not contain wildcards.');
  }

  if (isProduction) {
    if (process.env.COOKIE_SECURE !== 'true') {
      errors.push('COOKIE_SECURE must be "true" in production so the session cookie is HTTPS-only.');
    }
    if ((process.env.ALLOW_DEV_SEED || '').toLowerCase() === 'true') {
      errors.push('ALLOW_DEV_SEED must not be enabled in production.');
    }
    if (!process.env.APP_URL) {
      warnings.push('APP_URL is not set; invite and reset links cannot be generated.');
    }
  }

  const paymentProvider = (process.env.PAYMENT_PROVIDER || 'none').toLowerCase();
  if (paymentProvider === 'stripe') {
    if (!process.env.STRIPE_SECRET_KEY) errors.push('PAYMENT_PROVIDER=stripe requires STRIPE_SECRET_KEY.');
    if (!process.env.STRIPE_WEBHOOK_SECRET) {
      errors.push('PAYMENT_PROVIDER=stripe requires STRIPE_WEBHOOK_SECRET (webhook signatures cannot be verified without it).');
    }
    if (!process.env.APP_URL) errors.push('PAYMENT_PROVIDER=stripe requires APP_URL for checkout redirects.');
  } else if (paymentProvider === 'paymob') {
    if (!process.env.PAYMOB_API_KEY) errors.push('PAYMENT_PROVIDER=paymob requires PAYMOB_API_KEY.');
    if (!process.env.PAYMOB_HMAC_SECRET) {
      errors.push('PAYMENT_PROVIDER=paymob requires PAYMOB_HMAC_SECRET (callbacks cannot be verified without it).');
    }
    if (!process.env.PAYMOB_INTEGRATION_ID || !process.env.PAYMOB_IFRAME_ID) {
      errors.push('PAYMENT_PROVIDER=paymob requires PAYMOB_INTEGRATION_ID and PAYMOB_IFRAME_ID.');
    }
    if (!process.env.APP_URL) errors.push('PAYMENT_PROVIDER=paymob requires APP_URL for checkout redirects.');
  } else if (paymentProvider !== 'none') {
    warnings.push(
      `PAYMENT_PROVIDER="${paymentProvider}" has no implementation in this codebase; paid plan changes stay disabled.`,
    );
  }

  if (isProduction && (process.env.BILLING_SANDBOX_MODE || '').toLowerCase() === 'true') {
    warnings.push('BILLING_SANDBOX_MODE is enabled in production: plan changes will not be charged.');
  }

  if (!process.env.EMAIL_PROVIDER || process.env.EMAIL_PROVIDER === 'console') {
    warnings.push('No email provider configured: invitations and password-reset links are generated but not delivered.');
  }
  if (!process.env.OPENAI_API_KEY) {
    warnings.push('OPENAI_API_KEY is not set: the AI assistant runs in clearly labelled local analysis mode.');
  }
  if ((process.env.STORAGE_PROVIDER || 'local') === 's3' && !process.env.STORAGE_BUCKET) {
    warnings.push('STORAGE_PROVIDER=s3 without STORAGE_BUCKET: file storage is not usable.');
  }

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n - ${errors.join('\n - ')}`);
  }
  return { warnings };
}

export function logEnvWarnings(warnings: string[]): void {
  const logger = new Logger('Config');
  for (const w of warnings) logger.warn(w);
}
