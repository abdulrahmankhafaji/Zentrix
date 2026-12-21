import { Controller, Get, Module, Injectable, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../database/prisma.service';
import { CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { round2, sumMoney, toNum } from '../../common/utils/money.util';

const RANGE_DAYS: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90, '1y': 365 };

function rangeDays(range?: string): number {
  return RANGE_DAYS[range || '30d'] || 30;
}

function rangeStart(range?: string): Date {
  return new Date(Date.now() - rangeDays(range) * 86400_000);
}

function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(d: Date): string {
  return d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
}

function addMonths(d: Date, months: number): Date {
  const copy = new Date(d.getTime());
  copy.setUTCMonth(copy.getUTCMonth() + months);
  return copy;
}

/**
 * Analytics are computed from the organization's own records only. Nothing here
 * is synthesised: if there is no won revenue in a month the value is 0, not a
 * plausible-looking curve. Weighted pipeline is explicitly labelled as such
 * (value × probability) so it is never mistaken for booked revenue.
 */
@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard(auth: AuthContext, range?: string) {
    const orgId = auth.organizationId;
    const from = rangeStart(range);
    const previousFrom = new Date(from.getTime() - rangeDays(range) * 86400_000);
    const now = new Date();

    const [leadsInRange, previousLeads, deals, activities, upcomingTasks, pipeline, members] = await Promise.all([
      this.prisma.lead.findMany({
        where: { organizationId: orgId, deletedAt: null, createdAt: { gte: from } },
        select: { id: true, status: true, createdAt: true },
      }),
      this.prisma.lead.count({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: previousFrom, lt: from } } }),
      this.prisma.deal.findMany({
        where: { organizationId: orgId },
        include: { stage: true, owner: { select: { id: true, firstName: true, lastName: true } } },
      }),
      this.prisma.activityLog.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: 'desc' }, take: 6 }),
      this.prisma.task.findMany({
        where: { organizationId: orgId, status: { not: 'COMPLETED' } },
        orderBy: { dueAt: 'asc' },
        take: 5,
      }),
      this.prisma.pipeline.findFirst({
        where: { organizationId: orgId, isDefault: true },
        include: { stages: { orderBy: { sortOrder: 'asc' } } },
      }),
      this.prisma.organizationMembership.count({ where: { organizationId: orgId, status: 'ACTIVE' } }),
    ]);

    const wonInRange = deals.filter((d) => d.status === 'WON' && d.wonAt && d.wonAt >= from);
    const wonPrevious = deals.filter((d) => d.status === 'WON' && d.wonAt && d.wonAt >= previousFrom && d.wonAt < from);
    const openDeals = deals.filter((d) => d.status === 'OPEN');
    const activeDeals = openDeals.length;
    const totalRevenue = sumMoney(wonInRange.map((d) => d.value));
    const totalPipeline = sumMoney(openDeals.map((d) => d.value));
    const weightedPipeline = sumMoney(openDeals.map((d) => toNum(d.value) * (d.probability / 100)));
    const conversionRate = leadsInRange.length > 0
      ? Number(((leadsInRange.filter((l) => ['QUALIFIED', 'CONVERTED'].includes(l.status)).length / leadsInRange.length) * 100).toFixed(1))
      : 0;

    const pctChange = (current: number, previous: number): number | null =>
      previous > 0 ? Number((((current - previous) / previous) * 100).toFixed(1)) : null;

    // Twelve real monthly buckets of won revenue, plus the same months a year earlier.
    const revenueSeries = Array.from({ length: 12 }, (_, i) => {
      const monthDate = addMonths(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), i - 11);
      const next = addMonths(monthDate, 1);
      const key = monthKey(monthDate);
      const prevKey = monthKey(addMonths(monthDate, -12));
      const current = sumMoney(
        deals
          .filter((d) => d.status === 'WON' && d.wonAt && monthKey(d.wonAt) === key)
          .map((d) => d.value),
      );
      const previous = sumMoney(
        deals
          .filter((d) => d.status === 'WON' && d.wonAt && monthKey(d.wonAt) === prevKey)
          .map((d) => d.value),
      );
      return { month: monthLabel(monthDate), period: key, current, previous, nextPeriodStart: next };
    }).map(({ nextPeriodStart, ...rest }) => rest);

    const stageSummary = (pipeline?.stages || []).map((st) => {
      const stageDeals = deals.filter((d) => d.stageId === st.id);
      return {
        name: st.name,
        slug: st.slug,
        color: st.color,
        count: stageDeals.length,
        value: sumMoney(stageDeals.map((d) => d.value)),
      };
    });

    // Won revenue by owner in the selected range, with open weighted pipeline as a
    // separate, clearly labelled number.
    const perfMap = new Map<string, { id: string; name: string; dealsWon: number; revenue: number; weightedPipeline: number }>();
    for (const d of deals) {
      if (!d.owner) continue;
      const cur = perfMap.get(d.owner.id) || {
        id: d.owner.id,
        name: `${d.owner.firstName} ${d.owner.lastName}`,
        dealsWon: 0,
        revenue: 0,
        weightedPipeline: 0,
      };
      if (d.status === 'WON' && d.wonAt && d.wonAt >= from) {
        cur.dealsWon += 1;
        cur.revenue = round2(cur.revenue + toNum(d.value));
      } else if (d.status === 'OPEN') {
        cur.weightedPipeline = round2(cur.weightedPipeline + toNum(d.value) * (d.probability / 100));
      }
      perfMap.set(d.owner.id, cur);
    }
    const topPerformers = Array.from(perfMap.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 4);

    return {
      range: range || '30d',
      metrics: {
        totalLeads: leadsInRange.length,
        activeDeals,
        totalRevenue,
        totalPipelineValue: totalPipeline,
        weightedPipelineValue: weightedPipeline,
        conversionRate,
        teamMembers: members,
      },
      trends: {
        leads: pctChange(leadsInRange.length, previousLeads),
        revenue: pctChange(totalRevenue, sumMoney(wonPrevious.map((d) => d.value))),
        // No historical snapshot of "active deals" exists, so no trend is claimed.
        activeDeals: null,
      },
      revenueSeries,
      stageSummary,
      recentActivities: activities,
      upcomingTasks: upcomingTasks.map((t) => ({
        ...t,
        isOverdue: Boolean(t.dueAt && t.dueAt.getTime() < Date.now() && t.status !== 'COMPLETED'),
      })),
      topPerformers,
      definitions: {
        totalRevenue: 'Sum of deal value for deals marked WON with a won date inside the selected range.',
        weightedPipeline: 'Sum of open deal value × stage probability. Not booked revenue.',
        conversionRate: 'Share of leads created in the range that reached QUALIFIED or CONVERTED.',
      },
    };
  }

  async salesReports(auth: AuthContext, range?: string) {
    const orgId = auth.organizationId;
    const from = rangeStart(range);
    const [deals, leads, teams, pipeline, teamMembers] = await Promise.all([
      this.prisma.deal.findMany({
        where: { organizationId: orgId },
        include: { stage: true, owner: { select: { id: true, firstName: true, lastName: true } }, company: { select: { name: true } } },
        orderBy: { value: 'desc' },
      }),
      this.prisma.lead.findMany({ where: { organizationId: orgId, deletedAt: null, createdAt: { gte: from } } }),
      this.prisma.team.findMany({ where: { organizationId: orgId } }),
      this.prisma.pipeline.findFirst({ where: { organizationId: orgId, isDefault: true }, include: { stages: { orderBy: { sortOrder: 'asc' } } } }),
      this.prisma.teamMember.findMany({ where: { team: { organizationId: orgId } }, select: { teamId: true, userId: true } }),
    ]);

    const wonInRange = deals.filter((d) => d.status === 'WON' && d.wonAt && d.wonAt >= from);
    const totalRevenue = sumMoney(wonInRange.map((d) => d.value));
    const avgDeal = wonInRange.length > 0 ? round2(totalRevenue / wonInRange.length) : 0;

    // Weekly buckets of won revenue across the selected range (max 12 weeks).
    const weeks = Math.min(12, Math.max(1, Math.ceil(rangeDays(range) / 7)));
    const revenueOverTime = Array.from({ length: weeks }, (_, i) => {
      const weekStart = new Date(Date.now() - (weeks - i) * 7 * 86400_000);
      const weekEnd = new Date(weekStart.getTime() + 7 * 86400_000);
      const revenue = sumMoney(
        wonInRange.filter((d) => d.wonAt && d.wonAt >= weekStart && d.wonAt < weekEnd).map((d) => d.value),
      );
      return { week: `W${i + 1}`, from: weekStart.toISOString().slice(0, 10), revenue };
    });

    const sourceMap = new Map<string, number>();
    for (const l of leads) {
      sourceMap.set(l.source, round2((sourceMap.get(l.source) || 0) + toNum(l.estimatedValue)));
    }

    const dealsByStage = (pipeline?.stages || []).map((s) => {
      const stageDeals = deals.filter((d) => d.stageId === s.id);
      return { stage: s.name, color: s.color, count: stageDeals.length, value: sumMoney(stageDeals.map((d) => d.value)) };
    });

    // Team revenue is derived from deals owned by that team's members.
    const membersByTeam = new Map<string, Set<string>>();
    for (const tm of teamMembers) {
      if (!membersByTeam.has(tm.teamId)) membersByTeam.set(tm.teamId, new Set());
      membersByTeam.get(tm.teamId)!.add(tm.userId);
    }
    const salesByTeam = teams.map((t) => {
      const userIds = membersByTeam.get(t.id) || new Set<string>();
      const teamWon = wonInRange.filter((d) => d.ownerId && userIds.has(d.ownerId));
      const revenue = sumMoney(teamWon.map((d) => d.value));
      return {
        id: t.id,
        name: t.name,
        dealsWon: teamWon.length,
        revenue,
        target: round2(t.revenueTarget),
        achievement: toNum(t.revenueTarget) > 0 ? Math.min(100, Math.round((revenue / toNum(t.revenueTarget)) * 100)) : 0,
      };
    });

    return {
      range: range || '30d',
      metrics: {
        totalRevenue,
        totalDeals: deals.length,
        wonDeals: wonInRange.length,
        averageDealValue: avgDeal,
      },
      revenueOverTime,
      dealsByStage,
      revenueBySource: Array.from(sourceMap.entries()).map(([name, value]) => ({ name, value })),
      topDeals: deals.slice(0, 6),
      salesByTeam,
      definitions: {
        totalRevenue: 'Won deal value with a won date inside the selected range.',
        revenueOverTime: 'Won revenue bucketed by week inside the selected range.',
        revenueBySource: 'Estimated lead value created in the range, grouped by lead source (not won revenue).',
      },
    };
  }

  async performance(auth: AuthContext) {
    const orgId = auth.organizationId;
    const [deals, leads, teams, teamMembers] = await Promise.all([
      this.prisma.deal.findMany({ where: { organizationId: orgId }, include: { owner: { select: { id: true, firstName: true, lastName: true } } } }),
      this.prisma.lead.findMany({ where: { organizationId: orgId, deletedAt: null } }),
      this.prisma.team.findMany({ where: { organizationId: orgId } }),
      this.prisma.teamMember.findMany({ where: { team: { organizationId: orgId } }, select: { teamId: true, userId: true } }),
    ]);

    const won = deals.filter((d) => d.status === 'WON');
    const lost = deals.filter((d) => d.status === 'LOST');
    const totalRev = sumMoney(won.map((d) => d.value));
    const closedCount = won.length + lost.length;
    const convRate = closedCount > 0 ? Number(((won.length / closedCount) * 100).toFixed(1)) : 0;

    // Real average sales cycle: mean days between deal creation and won date.
    const cycles = won
      .filter((d) => d.wonAt)
      .map((d) => (d.wonAt!.getTime() - d.createdAt.getTime()) / 86400_000)
      .filter((days) => days >= 0);
    const avgSalesCycleDays = cycles.length > 0
      ? Number((cycles.reduce((a, b) => a + b, 0) / cycles.length).toFixed(1))
      : null;

    const byEmp = new Map<string, { id: string; name: string; dealsWon: number; revenue: number; target: number }>();
    for (const d of deals) {
      if (!d.owner) continue;
      const e = byEmp.get(d.owner.id) || { id: d.owner.id, name: `${d.owner.firstName} ${d.owner.lastName}`, dealsWon: 0, revenue: 0, target: 0 };
      if (d.status === 'WON') {
        e.dealsWon += 1;
        e.revenue = round2(e.revenue + toNum(d.value));
      }
      byEmp.set(d.owner.id, e);
    }
    const leaderboard = Array.from(byEmp.values())
      .map((e) => ({ ...e, achievement: e.target > 0 ? Math.min(150, Math.round((e.revenue / e.target) * 100)) : null }))
      .sort((a, b) => b.revenue - a.revenue);

    const leadTotal = Math.max(1, leads.length);
    const membersByTeam = new Map<string, Set<string>>();
    for (const tm of teamMembers) {
      if (!membersByTeam.has(tm.teamId)) membersByTeam.set(tm.teamId, new Set());
      membersByTeam.get(tm.teamId)!.add(tm.userId);
    }

    return {
      metrics: {
        totalRevenue: totalRev,
        dealsWon: won.length,
        conversionRate: convRate,
        avgSalesCycleDays,
        avgSalesCycleSample: cycles.length,
      },
      salesByEmployee: leaderboard.slice(0, 6),
      revenueByTeam: teams.map((t) => {
        const userIds = membersByTeam.get(t.id) || new Set<string>();
        return { name: t.name, value: sumMoney(won.filter((d) => d.ownerId && userIds.has(d.ownerId)).map((d) => d.value)) };
      }),
      funnel: [
        { stage: 'Leads', count: leads.length, pct: 100 },
        { stage: 'Contacted', count: leads.filter((l) => l.status !== 'NEW').length, pct: Math.round((leads.filter((l) => l.status !== 'NEW').length / leadTotal) * 100) },
        { stage: 'Qualified', count: leads.filter((l) => ['QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'CONVERTED'].includes(l.status)).length, pct: Math.round((leads.filter((l) => ['QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'CONVERTED'].includes(l.status)).length / leadTotal) * 100) },
        { stage: 'Deals Open', count: deals.filter((d) => d.status === 'OPEN').length, pct: Math.min(100, Math.round((deals.filter((d) => d.status === 'OPEN').length / leadTotal) * 100)) },
        { stage: 'Won', count: won.length, pct: Math.min(100, Math.round((won.length / leadTotal) * 100)) },
      ],
      wonVsLost: [{ name: 'Won', value: won.length }, { name: 'Lost', value: lost.length }],
      leaderboard,
    };
  }
}

@ApiTags('Analytics')
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly svc: AnalyticsService) {}
  @Get('dashboard') @RequirePermissions('dashboard.view') dashboard(@CurrentAuth() auth: AuthContext, @Query('range') range?: string) { return this.svc.dashboard(auth, range); }
  @Get('sales-reports') @RequirePermissions('analytics.view') salesReports(@CurrentAuth() auth: AuthContext, @Query('range') range?: string) { return this.svc.salesReports(auth, range); }
  @Get('performance') @RequirePermissions('analytics.view') performance(@CurrentAuth() auth: AuthContext) { return this.svc.performance(auth); }
}

@Module({ controllers: [AnalyticsController], providers: [AnalyticsService] })
export class AnalyticsModule {}
