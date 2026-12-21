import { Controller, Get, Query, Res, Module, Injectable } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { PrismaService } from '../../database/prisma.service';
import { CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { parsePagination, toCsv } from '../../common/utils/security.util';

@Injectable()
export class ActivitiesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(auth: AuthContext, q: Record<string, string>) {
    const { page, limit, skip } = parsePagination(q);
    const where: any = { organizationId: auth.organizationId };
    if (q.entityType && q.entityType !== 'ALL') where.entityType = q.entityType;
    if (q.actorType && q.actorType !== 'ALL') where.actorType = q.actorType;
    if (q.search?.trim()) {
      where.OR = [{ summary: { contains: q.search.trim() } }, { actorName: { contains: q.search.trim() } }];
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [rows, total, allCount, todayCount, userCount, sysCount] = await Promise.all([
      this.prisma.activityLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: limit }),
      this.prisma.activityLog.count({ where }),
      this.prisma.activityLog.count({ where: { organizationId: auth.organizationId } }),
      this.prisma.activityLog.count({ where: { organizationId: auth.organizationId, createdAt: { gte: today } } }),
      this.prisma.activityLog.count({ where: { organizationId: auth.organizationId, actorType: 'USER' } }),
      this.prisma.activityLog.count({ where: { organizationId: auth.organizationId, actorType: 'SYSTEM' } }),
    ]);
    return {
      data: rows,
      meta: {
        page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)),
        metrics: { totalActivities: allCount, today: todayCount, userActions: userCount, systemEvents: sysCount },
      },
    };
  }

  async exportCsv(auth: AuthContext, res: Response) {
    const rows = await this.prisma.activityLog.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    const csv = toCsv(
      ['Timestamp', 'Actor', 'Type', 'Entity', 'Action', 'Summary', 'IP'],
      rows.map((r) => [r.createdAt.toISOString(), r.actorName, r.actorType, r.entityType, r.action, r.summary, r.ipAddress || '']),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="zentrix-activities.csv"');
    res.send(csv);
  }
}

@ApiTags('Activities')
@Controller('activities')
export class ActivitiesController {
  constructor(private readonly svc: ActivitiesService) {}
  @Get() @RequirePermissions('activities.view') list(@CurrentAuth() auth: AuthContext, @Query() q: Record<string, string>) { return this.svc.list(auth, q); }
  @Get('export') @RequirePermissions('activities.export') export(@CurrentAuth() auth: AuthContext, @Res() res: Response) { return this.svc.exportCsv(auth, res); }
}

@Module({ controllers: [ActivitiesController], providers: [ActivitiesService] })
export class ActivitiesModule {}
