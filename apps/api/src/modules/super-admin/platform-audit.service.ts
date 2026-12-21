import { Global, Injectable, Module } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export interface PlatformAuditPayload {
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

/**
 * Append-only audit trail for platform-level (super admin) actions.
 *
 * Organization-scoped actions are recorded in `ActivityLog`, which belongs to a
 * tenant. Actions taken *on* tenants from the platform console have no tenant to
 * belong to, so they are recorded here. There is deliberately no update or delete
 * method: the API can only append and read.
 */
@Injectable()
export class PlatformAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(payload: PlatformAuditPayload): Promise<void> {
    try {
      await this.prisma.platformAuditLog.create({
        data: {
          actorUserId: payload.actorUserId || null,
          actorEmail: payload.actorEmail || null,
          action: payload.action,
          entityType: payload.entityType,
          entityId: payload.entityId || null,
          summary: payload.summary,
          metadataJson: payload.metadata ? JSON.stringify(payload.metadata) : null,
          ipAddress: payload.ipAddress || null,
        },
      });
    } catch {
      // Never break the administrative action because the audit write failed.
    }
  }

  async list(q: { page?: string; limit?: string; entityType?: string; action?: string; search?: string }) {
    const page = Math.max(1, Number(q.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(q.limit) || 25));
    const where: Record<string, unknown> = {};
    if (q.entityType && q.entityType !== 'ALL') where.entityType = q.entityType;
    if (q.action && q.action !== 'ALL') where.action = q.action;
    if (q.search?.trim()) where.summary = { contains: q.search.trim() };

    const [rows, total] = await Promise.all([
      this.prisma.platformAuditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.platformAuditLog.count({ where }),
    ]);
    return { data: rows, meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
  }
}

@Global()
@Module({
  providers: [PlatformAuditService],
  exports: [PlatformAuditService],
})
export class PlatformAuditModule {}
