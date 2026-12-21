import {
  Controller, Get, Post, Patch, Param, Query, Body, Module, Injectable, NotFoundException, BadRequestException, Logger,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsString, IsOptional, IsNumber, IsBoolean, IsIn, MaxLength, Min, Max } from 'class-validator';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { PlatformAuditService } from './platform-audit.service';
import { RequireSuperAdmin, CurrentAuth, AuthContext } from '../../common/decorators/auth.decorators';
import { slugify } from '../../common/utils/security.util';
import { round2, toNum } from '../../common/utils/money.util';

const ORG_STATUSES = ['ACTIVE', 'TRIAL', 'SUSPENDED', 'ARCHIVED'] as const;

class UpdateOrgStatusDto {
  @IsIn(ORG_STATUSES as unknown as string[]) status: string;
}

class PlanInputDto {
  @IsString() @MaxLength(80) name: string;
  @IsOptional() @IsString() @MaxLength(400) description?: string;
  @IsNumber() @Min(0) @Max(1_000_000) monthlyPrice: number;
  @IsNumber() @Min(0) @Max(1_000_000) annualPrice: number;
  @IsOptional() @IsNumber() @Min(-1) @Max(1_000_000) maxMembers?: number;
  @IsOptional() @IsNumber() @Min(-1) @Max(10_000) maxWorkspaces?: number;
  @IsOptional() @IsNumber() @Min(-1) @Max(100_000_000) maxLeads?: number;
  @IsOptional() @IsNumber() @Min(-1) @Max(10_000_000) maxAiRequests?: number;
  @IsOptional() @IsBoolean() isPopular?: boolean;
  @IsOptional() @IsBoolean() isArchived?: boolean;
}

class UpdatePlanDto {
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(400) description?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) monthlyPrice?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) annualPrice?: number;
  @IsOptional() @IsNumber() @Min(-1) @Max(1_000_000) maxMembers?: number;
  @IsOptional() @IsNumber() @Min(-1) @Max(10_000) maxWorkspaces?: number;
  @IsOptional() @IsNumber() @Min(-1) @Max(100_000_000) maxLeads?: number;
  @IsOptional() @IsNumber() @Min(-1) @Max(10_000_000) maxAiRequests?: number;
  @IsOptional() @IsBoolean() isPopular?: boolean;
  @IsOptional() @IsBoolean() isArchived?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

function monthLabel(d: Date): string {
  return d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
}

/**
 * Platform-level reporting. Metrics are derived from stored records; anything
 * that cannot be reconstructed from history is reported as unavailable rather
 * than filled with a plausible-looking number.
 */
@Injectable()
export class SuperAdminService {
  private readonly logger = new Logger('SuperAdmin');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly platformAudit: PlatformAuditService,
  ) {}

  async dashboard() {
    const [orgs, users, subs, payments, recentOrgs, contactRequests] = await Promise.all([
      this.prisma.organization.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prisma.user.count(),
      this.prisma.subscription.findMany({ include: { plan: true, organization: { select: { name: true } } } }),
      this.prisma.paymentTransaction.findMany({ include: { organization: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 10 }),
      this.prisma.organization.findMany({
        include: {
          _count: { select: { memberships: true, workspaces: true } },
          subscriptions: { include: { plan: { select: { name: true } } }, take: 1 },
        },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      this.prisma.contactRequest.count(),
    ]);

    const activeSubs = subs.filter((s) => s.status === 'ACTIVE' || s.status === 'TRIALING');
    const mrr = round2(activeSubs.reduce((sum, s) => sum + (s.billingCycle === 'ANNUAL' ? toNum(s.plan.annualPrice) : toNum(s.plan.monthlyPrice)), 0));
    const planDistMap = new Map<string, number>();
    for (const s of activeSubs) planDistMap.set(s.plan.name, (planDistMap.get(s.plan.name) || 0) + 1);

    // MRR per month reconstructed from subscription start dates: a subscription
    // counts for a month if it started on/before that month's end and has not been
    // cancelled before it.
    const now = new Date();
    const mrrSeries = Array.from({ length: 7 }, (_, i) => {
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (6 - i), 1));
      const monthEnd = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1));
      const value = subs
        .filter((s) => {
          if (s.createdAt >= monthEnd) return false;
          if (s.status === 'CANCELED' && s.currentPeriodEnd < monthStart) return false;
          return true;
        })
        .reduce((sum, s) => sum + (s.billingCycle === 'ANNUAL' ? toNum(s.plan.annualPrice) : toNum(s.plan.monthlyPrice)), 0);
      return { month: monthLabel(monthStart), mrr: round2(value) };
    });

    const newOrgsSeries = Array.from({ length: 7 }, (_, i) => {
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (6 - i), 1));
      const monthEnd = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1));
      const inMonth = orgs.filter((o) => o.createdAt >= monthStart && o.createdAt < monthEnd);
      return {
        month: monthLabel(monthStart),
        total: inMonth.length,
        active: inMonth.filter((o) => o.status === 'ACTIVE').length,
        trial: inMonth.filter((o) => o.status === 'TRIAL').length,
      };
    });

    // Churn: subscriptions cancelled in the last 30 days over the active base 30
    // days ago. Undefined when there was no base to measure against.
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400_000);
    const cancelledRecently = subs.filter((s) => s.status === 'CANCELED' && s.updatedAt >= thirtyDaysAgo).length;
    const baseThirtyDaysAgo = subs.filter((s) => s.createdAt < thirtyDaysAgo).length;
    const churnRate = baseThirtyDaysAgo > 0 ? Number(((cancelledRecently / baseThirtyDaysAgo) * 100).toFixed(2)) : null;

    return {
      metrics: {
        totalOrganizations: orgs.length,
        activeOrganizations: orgs.filter((o) => o.status === 'ACTIVE').length,
        totalUsers: users,
        mrr,
        activeSubscriptions: activeSubs.length,
        cancelledLast30Days: cancelledRecently,
        churnRate,
        contactRequests,
      },
      revenueGrowth: mrrSeries,
      newOrganizationsSeries: newOrgsSeries,
      planDistribution: Array.from(planDistMap.entries()).map(([name, value]) => ({ name, value })),
      recentOrganizations: recentOrgs,
      recentPayments: payments,
      systemHealth: [
        { name: 'API', status: 'OPERATIONAL' },
        { name: 'Database', status: 'OPERATIONAL' },
        { name: 'Redis', status: process.env.REDIS_URL ? 'CONFIGURED' : 'NOT_CONFIGURED' },
        { name: 'Socket.IO', status: 'OPERATIONAL' },
        { name: 'Payment Gateway', status: process.env.STRIPE_SECRET_KEY ? 'CONFIGURED' : 'NOT_CONFIGURED' },
      ],
      definitions: {
        mrr: 'Sum of monthly price (or annual price for annual subscriptions) of ACTIVE and TRIALING subscriptions.',
        churnRate: 'Subscriptions cancelled in the last 30 days as a share of subscriptions that existed 30 days ago. Null when there is no base.',
      },
    };
  }

  async organizations(q: Record<string, string>) {
    const where: any = {};
    if (q.status && q.status !== 'ALL') where.status = q.status;
    if (q.search?.trim()) where.name = { contains: q.search.trim() };

    const orgs = await this.prisma.organization.findMany({
      where,
      include: {
        _count: { select: { memberships: true, workspaces: true, leads: true } },
        subscriptions: { include: { plan: { select: { name: true } } }, take: 1 },
        memberships: {
          where: { role: { isSystem: true, slug: 'owner' } },
          include: { user: { select: { firstName: true, lastName: true, email: true } } },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    const all = await this.prisma.organization.findMany({ select: { status: true } });
    return {
      data: orgs,
      meta: {
        total: all.length,
        active: all.filter((o) => o.status === 'ACTIVE').length,
        trial: all.filter((o) => o.status === 'TRIAL').length,
        suspended: all.filter((o) => o.status === 'SUSPENDED').length,
      },
    };
  }

  async updateOrgStatus(auth: AuthContext, id: string, dto: UpdateOrgStatusDto) {
    const org = await this.prisma.organization.findUnique({ where: { id } });
    if (!org) throw new NotFoundException('Organization not found');
    const updated = await this.prisma.organization.update({ where: { id }, data: { status: dto.status } });
    await this.audit.log({
      organizationId: id,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      actorEmail: auth.email,
      action: 'UPDATED',
      entityType: 'Organization',
      entityId: id,
      summary: `Platform admin changed organization status from ${org.status} to ${dto.status}`,
    });
    await this.platformAudit.log({
      actorUserId: auth.userId,
      actorEmail: auth.email,
      action: 'ORGANIZATION_STATUS_CHANGED',
      entityType: 'Organization',
      entityId: id,
      summary: `Changed ${org.name} status from ${org.status} to ${dto.status}`,
      metadata: { previousStatus: org.status, newStatus: dto.status },
    });
    return updated;
  }

  auditLogs(q: Record<string, string>) {
    return this.platformAudit.list(q);
  }

  async plans() {
    const [plans, subscriptions, payments] = await Promise.all([
      this.prisma.subscriptionPlan.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.subscription.findMany({
        include: { organization: { select: { name: true } }, plan: { select: { name: true, monthlyPrice: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.paymentTransaction.findMany({
        include: { organization: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);
    return {
      plans: plans.map((p) => ({
        ...p,
        monthlyPrice: round2(p.monthlyPrice),
        annualPrice: round2(p.annualPrice),
        features: JSON.parse(p.featuresJson || '[]'),
      })),
      subscriptions,
      payments,
    };
  }

  async createPlan(auth: AuthContext, dto: PlanInputDto) {
    const base = slugify(dto.name);
    let slug = base;
    let attempt = 1;
    while (await this.prisma.subscriptionPlan.findUnique({ where: { slug } })) {
      slug = `${base}-${++attempt}`;
    }
    const plan = await this.prisma.subscriptionPlan.create({
      data: {
        slug,
        name: dto.name,
        description: dto.description || '',
        monthlyPrice: round2(dto.monthlyPrice),
        annualPrice: round2(dto.annualPrice),
        maxMembers: dto.maxMembers ?? 10,
        maxWorkspaces: dto.maxWorkspaces ?? 3,
        maxLeads: dto.maxLeads ?? 5000,
        maxAiRequests: dto.maxAiRequests ?? 500,
        isPopular: Boolean(dto.isPopular),
        featuresJson: JSON.stringify([`${dto.maxMembers ?? 10} Team Members`, `${dto.maxWorkspaces ?? 3} Workspaces`]),
      },
    });
    await this.platformAudit.log({
      actorUserId: auth.userId,
      actorEmail: auth.email,
      action: 'PLAN_CREATED',
      entityType: 'SubscriptionPlan',
      entityId: plan.id,
      summary: `Created plan ${plan.name} (${round2(plan.monthlyPrice)}/mo, ${round2(plan.annualPrice)}/mo annual)`,
      metadata: { slug: plan.slug, maxMembers: plan.maxMembers, maxWorkspaces: plan.maxWorkspaces },
    });
    this.logger.log(`Platform admin ${auth.email} created plan ${plan.slug}`);
    return plan;
  }

  async updatePlan(auth: AuthContext, id: string, dto: UpdatePlanDto) {
    const existing = await this.prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Plan not found');
    if (dto.name && dto.name !== existing.name) {
      const clash = await this.prisma.subscriptionPlan.findUnique({ where: { slug: slugify(dto.name) } });
      if (clash && clash.id !== id) throw new BadRequestException('A plan with that name already exists');
    }
    const plan = await this.prisma.subscriptionPlan.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.name && dto.name !== existing.name ? { slug: slugify(dto.name) } : {}),
        ...(dto.monthlyPrice !== undefined ? { monthlyPrice: round2(dto.monthlyPrice) } : {}),
        ...(dto.annualPrice !== undefined ? { annualPrice: round2(dto.annualPrice) } : {}),
      },
    });
    await this.platformAudit.log({
      actorUserId: auth.userId,
      actorEmail: auth.email,
      action: 'PLAN_UPDATED',
      entityType: 'SubscriptionPlan',
      entityId: plan.id,
      summary: `Updated plan ${plan.name}`,
      metadata: { changes: Object.keys(dto) },
    });
    this.logger.log(`Platform admin ${auth.email} updated plan ${plan.slug}`);
    return plan;
  }
}

@ApiTags('Super Admin')
@RequireSuperAdmin()
@Controller('super-admin')
export class SuperAdminController {
  constructor(private readonly svc: SuperAdminService) {}
  @Get('dashboard') dashboard() { return this.svc.dashboard(); }
  @Get('organizations') orgs(@Query() q: Record<string, string>) { return this.svc.organizations(q); }
  @Patch('organizations/:id/status') status(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: UpdateOrgStatusDto) { return this.svc.updateOrgStatus(auth, id, dto); }
  @Get('audit-logs') auditLogs(@Query() q: Record<string, string>) { return this.svc.auditLogs(q); }
  @Get('plans') plans() { return this.svc.plans(); }
  @Post('plans') createPlan(@CurrentAuth() auth: AuthContext, @Body() dto: PlanInputDto) { return this.svc.createPlan(auth, dto); }
  @Patch('plans/:id') updatePlan(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: UpdatePlanDto) { return this.svc.updatePlan(auth, id, dto); }
}

@Module({ controllers: [SuperAdminController], providers: [SuperAdminService] })
export class SuperAdminModule {}
