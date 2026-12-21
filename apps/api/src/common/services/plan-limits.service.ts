import { ForbiddenException, Global, Injectable, Module } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export interface PlanLimits {
  planName: string;
  planSlug: string;
  status: string;
  maxMembers: number;
  maxWorkspaces: number;
  maxLeads: number;
  maxAiRequests: number;
}

const FALLBACK_LIMITS: PlanLimits = {
  planName: 'Starter',
  planSlug: 'starter',
  status: 'NONE',
  maxMembers: 3,
  maxWorkspaces: 1,
  maxLeads: 1000,
  maxAiRequests: 100,
};

export function startOfMonthUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
}

export function startOfNextMonthUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0));
}

/**
 * Plan entitlements, enforced on the server.
 *
 * A limit of -1 means unlimited. Every limit is checked in the service that
 * performs the write (invitations, member acceptance, workspaces, lead creation
 * and import, AI requests) so a client cannot exceed a plan by calling the API
 * directly.
 */
@Injectable()
export class PlanLimitsService {
  constructor(private readonly prisma: PrismaService) {}

  async getLimits(organizationId: string): Promise<PlanLimits> {
    const sub = await this.prisma.subscription.findFirst({
      where: { organizationId, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });
    if (!sub || !sub.plan) return FALLBACK_LIMITS;
    return {
      planName: sub.plan.name,
      planSlug: sub.plan.slug,
      status: sub.status,
      maxMembers: sub.plan.maxMembers,
      maxWorkspaces: sub.plan.maxWorkspaces,
      maxLeads: sub.plan.maxLeads,
      maxAiRequests: sub.plan.maxAiRequests,
    };
  }

  private unlimited(limit: number): boolean {
    return limit < 0;
  }

  /** Seats are consumed by active members plus invitations that have not expired. */
  async assertCanAddMembers(organizationId: string, additional = 1): Promise<void> {
    const limits = await this.getLimits(organizationId);
    if (this.unlimited(limits.maxMembers)) return;
    const [members, pendingInvites] = await Promise.all([
      this.prisma.organizationMembership.count({ where: { organizationId, status: 'ACTIVE' } }),
      this.prisma.invitation.count({
        where: { organizationId, status: 'PENDING', expiresAt: { gt: new Date() } },
      }),
    ]);
    if (members + pendingInvites + additional > limits.maxMembers) {
      throw new ForbiddenException(
        `Your ${limits.planName} plan allows ${limits.maxMembers} seats. ` +
          `${members} member(s) and ${pendingInvites} pending invitation(s) are already in use. ` +
          'Upgrade the plan or revoke an invitation to add more people.',
      );
    }
  }

  /**
   * Accepting an invitation does not consume a new seat: the pending invitation
   * already reserved one. This check therefore excludes the invitation being
   * accepted from the pending count.
   */
  async assertSeatAvailableForAccept(organizationId: string, invitationId: string): Promise<void> {
    const limits = await this.getLimits(organizationId);
    if (this.unlimited(limits.maxMembers)) return;
    const [members, pendingInvites] = await Promise.all([
      this.prisma.organizationMembership.count({ where: { organizationId, status: 'ACTIVE' } }),
      this.prisma.invitation.count({
        where: { organizationId, status: 'PENDING', expiresAt: { gt: new Date() }, id: { not: invitationId } },
      }),
    ]);
    if (members + pendingInvites + 1 > limits.maxMembers) {
      throw new ForbiddenException(
        `Your ${limits.planName} plan allows ${limits.maxMembers} seats and they are all in use. ` +
          'Upgrade the plan or remove a member before this invitation can be accepted.',
      );
    }
  }

  async assertCanAddWorkspaces(organizationId: string, additional = 1): Promise<void> {
    const limits = await this.getLimits(organizationId);
    if (this.unlimited(limits.maxWorkspaces)) return;
    const count = await this.prisma.workspace.count({ where: { organizationId, status: 'ACTIVE' } });
    if (count + additional > limits.maxWorkspaces) {
      throw new ForbiddenException(
        `Your ${limits.planName} plan allows ${limits.maxWorkspaces} active workspace(s). ${count} are in use.`,
      );
    }
  }

  async assertCanAddLeads(organizationId: string, additional = 1): Promise<void> {
    const limits = await this.getLimits(organizationId);
    if (this.unlimited(limits.maxLeads)) return;
    const count = await this.prisma.lead.count({ where: { organizationId, deletedAt: null } });
    if (count + additional > limits.maxLeads) {
      throw new ForbiddenException(
        `Your ${limits.planName} plan allows ${limits.maxLeads} leads. ${count} are in use.`,
      );
    }
  }

  /** AI quota is measured per calendar month (UTC). */
  async getAiUsageThisMonth(organizationId: string): Promise<{ used: number; limit: number }> {
    const limits = await this.getLimits(organizationId);
    const agg = await this.prisma.usageRecord.aggregate({
      where: {
        organizationId,
        metric: 'AI_REQUEST',
        periodStart: { gte: startOfMonthUtc() },
      },
      _sum: { quantity: true },
    });
    return { used: agg._sum.quantity || 0, limit: limits.maxAiRequests };
  }

  async assertAiQuota(organizationId: string): Promise<void> {
    const { used, limit } = await this.getAiUsageThisMonth(organizationId);
    if (limit < 0) return;
    if (used >= limit) {
      throw new ForbiddenException(
        `This month's AI request allowance (${limit}) is used up. Upgrade the plan to continue.`,
      );
    }
  }

  async recordUsage(organizationId: string, metric: string, quantity = 1, source = 'api'): Promise<void> {
    await this.prisma.usageRecord.create({
      data: {
        organizationId,
        metric,
        quantity,
        periodStart: startOfMonthUtc(),
        periodEnd: startOfNextMonthUtc(),
        source,
      },
    });
  }
}

@Global()
@Module({
  providers: [PlanLimitsService],
  exports: [PlanLimitsService],
})
export class PlanLimitsModule {}
