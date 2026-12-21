import {
  Controller, Get, Post, Delete, Param, Body, Req, Headers, HttpCode, Module, Injectable, Query,
  NotFoundException, BadRequestException, ForbiddenException, Logger,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsString, IsInt, Min, Max, MaxLength, IsIn } from 'class-validator';
import { createHash } from 'crypto';
import { Request } from 'express';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { Public, CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { generateOpaqueToken } from '../../common/utils/security.util';
import { BillingProviderService } from '../../common/services/billing-provider.service';
import { PaymobProviderService } from '../../common/services/paymob.service';
import { PlanLimitsService } from '../../common/services/plan-limits.service';
import { round2, toNum, sumMoney } from '../../common/utils/money.util';

class ChangePlanDto {
  @IsString() planSlug: string;
  @IsIn(['MONTHLY', 'ANNUAL']) billingCycle: string;
}

// Tokenized metadata ONLY — never accepts or stores raw PAN/CVC.
class SetupPaymentMethodDto {
  @IsString() @MaxLength(120) cardholderName: string;
  @IsIn(['Visa', 'Mastercard', 'Amex']) brand: string;
  @IsString() @MaxLength(8) last4: string;
  @IsInt() @Min(1) @Max(12) expiryMonth: number;
  @IsInt() @Min(2026) @Max(2045) expiryYear: number;
}

@Injectable()
export class BillingService {
  private readonly logger = new Logger('Billing');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly provider: BillingProviderService,
    private readonly planLimits: PlanLimitsService,
    private readonly paymob: PaymobProviderService,
  ) {}

  async listPlans() {
    const plans = await this.prisma.subscriptionPlan.findMany({
      where: { isActive: true, isArchived: false },
      orderBy: { sortOrder: 'asc' },
    });
    return plans.map((p) => ({
      ...p,
      monthlyPrice: round2(p.monthlyPrice),
      annualPrice: round2(p.annualPrice),
      features: JSON.parse(p.featuresJson || '[]'),
    }));
  }

  async getSubscription(auth: AuthContext) {
    const [sub, members, workspaces, leads, aiUsage, pm, invoices] = await Promise.all([
      this.prisma.subscription.findFirst({
        where: { organizationId: auth.organizationId },
        include: { plan: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.organizationMembership.count({ where: { organizationId: auth.organizationId, status: 'ACTIVE' } }),
      this.prisma.workspace.count({ where: { organizationId: auth.organizationId, status: 'ACTIVE' } }),
      this.prisma.lead.count({ where: { organizationId: auth.organizationId, deletedAt: null } }),
      this.planLimits.getAiUsageThisMonth(auth.organizationId),
      this.prisma.paymentMethod.findFirst({ where: { organizationId: auth.organizationId, isDefault: true } }),
      this.prisma.invoice.findMany({ where: { organizationId: auth.organizationId }, orderBy: { issuedAt: 'desc' }, take: 5 }),
    ]);

    const plan = sub?.plan;
    const cycle = sub?.billingCycle === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY';
    const nextPayment = plan ? round2(cycle === 'ANNUAL' ? toNum(plan.annualPrice) * 12 : toNum(plan.monthlyPrice)) : 0;

    return {
      subscription: sub
        ? {
            ...sub,
            plan: plan ? { ...plan, monthlyPrice: round2(plan.monthlyPrice), annualPrice: round2(plan.annualPrice), features: JSON.parse(plan.featuresJson || '[]') } : null,
          }
        : null,
      usage: {
        members,
        workspaces,
        leads,
        aiRequests: aiUsage.used,
        limits: {
          members: plan?.maxMembers ?? null,
          workspaces: plan?.maxWorkspaces ?? null,
          leads: plan?.maxLeads ?? null,
          aiRequests: plan?.maxAiRequests ?? null,
        },
      },
      defaultPaymentMethod: pm,
      recentInvoices: invoices,
      nextPayment,
      providerMode: this.provider.isStripeConfigured() ? 'stripe' : (process.env.PAYMENT_PROVIDER || 'none'),
      billingEnabled: this.provider.isStripeConfigured(),
      sandboxPlanChanges: !this.provider.isStripeConfigured() && this.provider.sandboxPlanChangesAllowed(),
    };
  }

  /**
   * Plan changes are only applied without payment when the deployment is
   * explicitly running in sandbox mode. With a provider configured the caller
   * receives a Checkout URL and the subscription changes only after a verified
   * webhook, never on the strength of a client request.
   */
  async changePlan(auth: AuthContext, dto: ChangePlanDto) {
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { slug: dto.planSlug } });
    if (!plan || plan.isArchived || !plan.isActive) throw new NotFoundException('Plan not found');
    const cycle = dto.billingCycle === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY';
    const price = cycle === 'ANNUAL' ? toNum(plan.annualPrice) : toNum(plan.monthlyPrice);

    if (plan.isCustom) {
      throw new BadRequestException('Enterprise plans are arranged with the sales team; they cannot be self-activated.');
    }

    // Downgrades must still respect the new seat limit.
    if (plan.maxMembers >= 0) {
      const members = await this.prisma.organizationMembership.count({
        where: { organizationId: auth.organizationId, status: 'ACTIVE' },
      });
      if (members > plan.maxMembers) {
        throw new BadRequestException(
          `${plan.name} allows ${plan.maxMembers} members but the organization has ${members}. Remove members before downgrading.`,
        );
      }
    }

    if (price > 0 && this.paymob.isConfigured()) {
      const link = await this.paymob.createPaymentLink({
        organizationId: auth.organizationId,
        planSlug: plan.slug,
        billingCycle: cycle,
        amountCents: Math.round(price * 100),
        currency: plan.currency || 'EGP',
        customerEmail: auth.email,
      });
      await this.audit.log({
        organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`,
        action: 'UPDATED', entityType: 'Subscription',
        summary: `Started Paymob checkout for ${plan.name} (${cycle}) — awaiting provider confirmation`,
      });
      return { requiresPayment: true, checkoutUrl: link.url, sessionId: link.orderId, notice: 'Complete the payment to activate the plan.' };
    }

    if (price > 0 && this.provider.isStripeConfigured()) {
      const appUrl = process.env.APP_URL || 'http://localhost:3000';
      const session = await this.provider.createCheckoutSession({
        organizationId: auth.organizationId,
        planSlug: plan.slug,
        billingCycle: cycle,
        customerEmail: auth.email,
        successUrl: `${appUrl}/billing/subscription?checkout=success`,
        cancelUrl: `${appUrl}/billing/plans?checkout=cancelled`,
      });
      await this.audit.log({
        organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`,
        action: 'UPDATED', entityType: 'Subscription',
        summary: `Started checkout for ${plan.name} (${cycle}) — awaiting provider confirmation`,
      });
      return { requiresPayment: true, checkoutUrl: session.url, sessionId: session.id, notice: 'Complete the payment to activate the plan.' };
    }

    if (price > 0 && !this.provider.sandboxPlanChangesAllowed()) {
      throw new ForbiddenException(
        'Paid plan changes are disabled on this deployment because no payment provider is configured. ' +
          'Set PAYMENT_PROVIDER=stripe with STRIPE_SECRET_KEY, or enable BILLING_SANDBOX_MODE for a demo environment.',
      );
    }

    const existing = await this.prisma.subscription.findFirst({ where: { organizationId: auth.organizationId } });
    const nextEnd = new Date(Date.now() + (cycle === 'ANNUAL' ? 365 : 30) * 86400_000);
    const updated = existing
      ? await this.prisma.subscription.update({
          where: { id: existing.id },
          data: { planId: plan.id, billingCycle: cycle, status: 'ACTIVE', cancelAtPeriodEnd: false, currentPeriodStart: new Date(), currentPeriodEnd: nextEnd },
          include: { plan: true },
        })
      : await this.prisma.subscription.create({
          data: { organizationId: auth.organizationId, planId: plan.id, billingCycle: cycle, provider: 'SANDBOX', status: 'ACTIVE', currentPeriodEnd: nextEnd },
          include: { plan: true },
        });
    await this.audit.log({
      organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'UPDATED', entityType: 'Subscription', entityId: updated.id,
      summary: `Sandbox plan changed to ${plan.name} (${cycle}) — no payment charged`,
    });
    return {
      ...updated,
      requiresPayment: false,
      notice: 'SANDBOX_MODE: plan changed locally without payment. Configure a payment provider before going live.',
    };
  }

  async cancelSubscription(auth: AuthContext) {
    const sub = await this.prisma.subscription.findFirst({ where: { organizationId: auth.organizationId } });
    if (!sub) throw new NotFoundException('Subscription not found');
    const updated = await this.prisma.subscription.update({ where: { id: sub.id }, data: { cancelAtPeriodEnd: true } });
    await this.audit.log({
      organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'UPDATED', entityType: 'Subscription', entityId: sub.id,
      summary: `Scheduled cancellation at period end (${sub.currentPeriodEnd.toISOString().slice(0, 10)})`,
    });
    return {
      ...updated,
      notice: this.provider.isStripeConfigured()
        ? 'Cancellation recorded locally. The provider subscription must be cancelled for the invoice stream to stop.'
        : undefined,
    };
  }

  async listInvoices(auth: AuthContext) {
    const [rows, sub] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { organizationId: auth.organizationId },
        orderBy: { issuedAt: 'desc' },
      }),
      this.prisma.subscription.findFirst({ where: { organizationId: auth.organizationId }, include: { plan: true }, orderBy: { createdAt: 'desc' } }),
    ]);
    const totalPaid = sumMoney(rows.filter((r) => r.status === 'PAID').map((r) => r.amount));
    const outstanding = sumMoney(rows.filter((r) => r.status !== 'PAID' && r.status !== 'VOID').map((r) => r.amount));
    const nextPayment = sub?.plan
      ? round2(sub.billingCycle === 'ANNUAL' ? toNum(sub.plan.annualPrice) * 12 : toNum(sub.plan.monthlyPrice))
      : 0;
    return {
      data: rows,
      meta: {
        totalPaid,
        outstanding,
        lastPayment: rows.find((r) => r.status === 'PAID')?.amount || 0,
        nextPayment,
        nextPaymentDue: sub?.currentPeriodEnd || null,
      },
    };
  }

  listPaymentMethods(auth: AuthContext) {
    return this.prisma.paymentMethod.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async addTokenizedPaymentMethod(auth: AuthContext, dto: SetupPaymentMethodDto) {
    // These records are display-only sandbox references. With a real provider the
    // card must be tokenized by the provider, never typed into this form.
    if (this.provider.isStripeConfigured()) {
      throw new BadRequestException(
        'This deployment uses a payment provider: add the card through the provider checkout, not this form.',
      );
    }
    const cleanLast4 = dto.last4.replace(/\D/g, '').slice(-4);
    if (cleanLast4.length !== 4) {
      throw new BadRequestException('Only the tokenized last 4 digits are accepted');
    }
    const count = await this.prisma.paymentMethod.count({ where: { organizationId: auth.organizationId } });
    const pm = await this.prisma.paymentMethod.create({
      data: {
        organizationId: auth.organizationId,
        provider: 'SANDBOX_TOKENIZED',
        providerPaymentMethodId: `pm_tok_${generateOpaqueToken(8)}`,
        cardholderName: dto.cardholderName.trim(),
        brand: dto.brand,
        last4: cleanLast4,
        expiryMonth: dto.expiryMonth,
        expiryYear: dto.expiryYear,
        isDefault: count === 0,
      },
    });
    await this.audit.log({
      organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'CREATED', entityType: 'PaymentMethod', entityId: pm.id,
      summary: `Added sandbox payment method ending ${cleanLast4}`,
    });
    return pm;
  }

  async setDefaultMethod(auth: AuthContext, id: string) {
    const pm = await this.prisma.paymentMethod.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!pm) throw new NotFoundException('Payment method not found');
    await this.prisma.$transaction([
      this.prisma.paymentMethod.updateMany({ where: { organizationId: auth.organizationId }, data: { isDefault: false } }),
      this.prisma.paymentMethod.update({ where: { id }, data: { isDefault: true } }),
    ]);
    return { ok: true };
  }

  async removeMethod(auth: AuthContext, id: string) {
    const pm = await this.prisma.paymentMethod.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!pm) throw new NotFoundException('Payment method not found');
    await this.prisma.paymentMethod.delete({ where: { id } });
    await this.audit.log({
      organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'DELETED', entityType: 'PaymentMethod', entityId: id, summary: 'Removed a payment method',
    });
    return { ok: true };
  }

  /**
   * Apply a verified Paymob TRANSACTION callback.
   *
   * The amount and currency are checked against the plan before anything is
   * written: a callback that pays less than the plan costs is rejected, not
   * applied. The transaction id makes a replayed delivery a no-op.
   */
  async handlePaymobCallback(transaction: Record<string, any>) {
    const parsed = PaymobProviderService.parseMerchantOrderId(transaction?.order?.merchant_order_id);
    if (!parsed) throw new BadRequestException('Callback does not reference a known order');
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { slug: parsed.planSlug } });
    if (!plan) throw new BadRequestException('Callback references an unknown plan');

    const succeeded = transaction.success === true && transaction.error_occured !== true;
    if (!succeeded) {
      return { ok: true, ignored: true, reason: 'transaction did not succeed' };
    }

    const expectedMinor = Math.round(
      (parsed.billingCycle === 'ANNUAL' ? toNum(plan.annualPrice) * 12 : toNum(plan.monthlyPrice)) * 100,
    );
    if (Number(transaction.amount_cents) !== expectedMinor) {
      throw new BadRequestException('Callback amount does not match the plan price');
    }
    const currency = String(transaction.currency || '').toUpperCase();
    if (currency && currency !== String(plan.currency || '').toUpperCase()) {
      throw new BadRequestException('Callback currency does not match the plan currency');
    }

    const eventId = `paymob_transaction_${transaction.id}`;
    const existing = await this.prisma.webhookEvent.findUnique({ where: { eventId } });
    if (existing) return { ok: true, duplicate: true };
    await this.prisma.webhookEvent.create({
      data: {
        provider: 'paymob',
        eventId,
        eventType: 'TRANSACTION',
        payloadHash: createHash('sha256').update(JSON.stringify(transaction)).digest('hex'),
      },
    });

    const periodEnd = new Date(Date.now() + (parsed.billingCycle === 'ANNUAL' ? 365 : 30) * 86400_000);
    const existingSub = await this.prisma.subscription.findFirst({ where: { organizationId: parsed.organizationId } });
    const data = {
      planId: plan.id,
      billingCycle: parsed.billingCycle,
      status: 'ACTIVE',
      provider: 'PAYMOB',
      providerSubscriptionId: String(transaction.order?.id ?? transaction.id),
      currentPeriodStart: new Date(),
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: false,
    };
    if (existingSub) {
      await this.prisma.subscription.update({ where: { id: existingSub.id }, data });
    } else {
      await this.prisma.subscription.create({ data: { organizationId: parsed.organizationId, ...data } });
    }
    await this.audit.log({
      organizationId: parsed.organizationId,
      actorType: 'SYSTEM',
      actorName: 'Paymob callback',
      action: 'UPDATED',
      entityType: 'Subscription',
      summary: `Subscription activated for ${plan.name} (${parsed.billingCycle}) after Paymob payment`,
    });
    return { ok: true };
  }

  /**
   * Apply a verified Stripe event. Idempotent: the provider event id is stored
   * once, and a replayed delivery returns without touching state again.
   */
  async handleStripeEvent(event: { id: string; type: string; data: { object: Record<string, any> } }) {
    const existing = await this.prisma.webhookEvent.findUnique({ where: { eventId: event.id } });
    if (existing) return { ok: true, duplicate: true };

    const payloadHash = createHash('sha256').update(JSON.stringify(event)).digest('hex');
    await this.prisma.webhookEvent.create({
      data: { provider: 'stripe', eventId: event.id, eventType: event.type, payloadHash },
    });

    const obj = event.data?.object || {};
    try {
      switch (event.type) {
        case 'checkout.session.completed': {
          const organizationId = obj.metadata?.organizationId || obj.client_reference_id;
          const planSlug = obj.metadata?.planSlug;
          const cycle = obj.metadata?.billingCycle === 'ANNUAL' ? 'ANNUAL' : 'MONTHLY';
          if (organizationId && planSlug) {
            const plan = await this.prisma.subscriptionPlan.findUnique({ where: { slug: planSlug } });
            if (plan) {
              const existingSub = await this.prisma.subscription.findFirst({ where: { organizationId } });
              const data = {
                planId: plan.id,
                billingCycle: cycle,
                status: 'ACTIVE',
                provider: 'STRIPE',
                providerCustomerId: obj.customer || null,
                providerSubscriptionId: obj.subscription || null,
                currentPeriodStart: new Date(),
                currentPeriodEnd: new Date(Date.now() + (cycle === 'ANNUAL' ? 365 : 30) * 86400_000),
                cancelAtPeriodEnd: false,
              };
              if (existingSub) {
                await this.prisma.subscription.update({ where: { id: existingSub.id }, data });
              } else {
                await this.prisma.subscription.create({ data: { organizationId, ...data } });
              }
              await this.audit.log({
                organizationId, actorType: 'SYSTEM', actorName: 'Stripe webhook',
                action: 'UPDATED', entityType: 'Subscription',
                summary: `Subscription activated for ${plan.name} (${cycle}) after checkout`,
              });
            }
          }
          break;
        }
        case 'customer.subscription.updated':
        case 'customer.subscription.deleted': {
          const providerSubscriptionId = obj.id;
          if (providerSubscriptionId) {
            const sub = await this.prisma.subscription.findFirst({ where: { providerSubscriptionId } });
            if (sub) {
              const status = event.type === 'customer.subscription.deleted' ? 'CANCELED' : (obj.status || 'ACTIVE').toUpperCase();
              await this.prisma.subscription.update({
                where: { id: sub.id },
                data: {
                  status,
                  currentPeriodEnd: obj.current_period_end ? new Date(obj.current_period_end * 1000) : sub.currentPeriodEnd,
                  cancelAtPeriodEnd: Boolean(obj.cancel_at_period_end),
                },
              });
              await this.audit.log({
                organizationId: sub.organizationId, actorType: 'SYSTEM', actorName: 'Stripe webhook',
                action: 'UPDATED', entityType: 'Subscription', entityId: sub.id,
                summary: `Provider subscription state: ${status}`,
              });
            }
          }
          break;
        }
        case 'invoice.paid':
        case 'invoice.payment_failed': {
          const providerInvoiceId = obj.id;
          if (providerInvoiceId) {
            const sub = obj.subscription
              ? await this.prisma.subscription.findFirst({ where: { providerSubscriptionId: obj.subscription } })
              : null;
            const organizationId = sub?.organizationId || obj.metadata?.organizationId;
            if (organizationId) {
              const amount = round2((obj.amount_paid ?? obj.amount_due ?? 0) / 100);
              const status = event.type === 'invoice.paid' ? 'PAID' : 'OVERDUE';
              const existingInvoice = await this.prisma.invoice.findFirst({ where: { providerInvoiceId } });
              if (existingInvoice) {
                await this.prisma.invoice.update({ where: { id: existingInvoice.id }, data: { status, amount, paidAt: status === 'PAID' ? new Date() : null } });
              } else {
                await this.prisma.invoice.create({
                  data: {
                    organizationId,
                    subscriptionId: sub?.id || null,
                    providerInvoiceId,
                    invoiceNumber: obj.number || `INV-${providerInvoiceId.slice(-10)}`,
                    description: obj.description || 'Subscription invoice',
                    amount,
                    currency: (obj.currency || 'usd').toUpperCase(),
                    status,
                    issuedAt: obj.created ? new Date(obj.created * 1000) : new Date(),
                    dueAt: obj.due_date ? new Date(obj.due_date * 1000) : new Date(),
                    paidAt: status === 'PAID' ? new Date() : null,
                  },
                });
              }
            }
          }
          break;
        }
        default:
          // Unhandled event types are recorded (for audit) and ignored.
          this.logger.log(`Recorded unhandled Stripe event type: ${event.type}`);
      }
    } catch (err) {
      this.logger.error(`Failed to apply Stripe event ${event.id}: ${(err as Error).message}`);
      // Remove the marker so the provider's retry can be processed again.
      await this.prisma.webhookEvent.delete({ where: { eventId: event.id } }).catch(() => undefined);
      throw err;
    }

    return { ok: true, processed: true };
  }
}

@ApiTags('Billing & Subscriptions')
@Controller()
export class BillingController {
  constructor(
    private readonly svc: BillingService,
    private readonly provider: BillingProviderService,
    private readonly paymob: PaymobProviderService,
  ) {}

  @Public() @Get('billing/plans') plans() { return this.svc.listPlans(); }
  @Get('billing/subscription') @RequirePermissions('billing.view') sub(@CurrentAuth() auth: AuthContext) { return this.svc.getSubscription(auth); }
  @Post('billing/change-plan') @RequirePermissions('billing.manage') changePlan(@CurrentAuth() auth: AuthContext, @Body() dto: ChangePlanDto) { return this.svc.changePlan(auth, dto); }
  @Post('billing/cancel') @RequirePermissions('billing.manage') cancel(@CurrentAuth() auth: AuthContext) { return this.svc.cancelSubscription(auth); }
  @Get('billing/invoices') @RequirePermissions('billing.view') invoices(@CurrentAuth() auth: AuthContext) { return this.svc.listInvoices(auth); }
  @Get('billing/payment-methods') @RequirePermissions('billing.view') pms(@CurrentAuth() auth: AuthContext) { return this.svc.listPaymentMethods(auth); }
  @Post('billing/payment-methods/setup') @RequirePermissions('billing.manage') addPm(@CurrentAuth() auth: AuthContext, @Body() dto: SetupPaymentMethodDto) { return this.svc.addTokenizedPaymentMethod(auth, dto); }
  @Post('billing/payment-methods/:id/default') @RequirePermissions('billing.manage') defPm(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.setDefaultMethod(auth, id); }
  @Delete('billing/payment-methods/:id') @RequirePermissions('billing.manage') delPm(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.removeMethod(auth, id); }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @HttpCode(200)
  @Post('webhooks/stripe')
  async stripeHook(@Req() req: Request & { rawBody?: Buffer }, @Headers('stripe-signature') sig?: string) {
    if (!process.env.STRIPE_WEBHOOK_SECRET) {
      throw new BadRequestException('Stripe webhook signature verification is not configured');
    }
    const raw = req.rawBody;
    if (!raw) throw new BadRequestException('Raw request body is required for signature verification');
    if (!this.provider.verifyWebhookSignature(raw, sig)) {
      // Signature failures are rejected before any state is read or written.
      throw new BadRequestException('Invalid Stripe webhook signature');
    }
    const event = this.provider.parseEvent(raw);
    return this.svc.handleStripeEvent(event);
  }

  /**
   * Paymob posts the transaction as JSON and signs it with an `hmac` query
   * parameter. Nothing is read or written until the signature checks out.
   */
  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @HttpCode(200)
  @Post('webhooks/paymob')
  async paymobHook(@Req() req: Request & { body?: any }, @Query('hmac') hmac?: string) {
    if (!this.paymob.hasHmacSecret()) {
      throw new BadRequestException('Paymob callback verification is not configured');
    }
    const body = req.body || {};
    const transaction = body.obj && typeof body.obj === 'object' ? body.obj : body;
    if (!this.paymob.verifyCallback(transaction, hmac)) {
      throw new BadRequestException('Invalid Paymob callback signature');
    }
    return this.svc.handlePaymobCallback(transaction);
  }
}

@Module({
  controllers: [BillingController],
  providers: [BillingService, BillingProviderService, PaymobProviderService],
})
export class BillingModule {}
