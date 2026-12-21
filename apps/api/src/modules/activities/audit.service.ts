import { Global, Injectable, Module } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export interface AuditPayload {
  organizationId: string;
  workspaceId?: string | null;
  actorUserId?: string | null;
  actorName?: string;
  actorEmail?: string | null;
  actorType?: 'USER' | 'SYSTEM';
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(payload: AuditPayload): Promise<void> {
    if (!payload.organizationId) return;
    try {
      await this.prisma.activityLog.create({
        data: {
          organizationId: payload.organizationId,
          workspaceId: payload.workspaceId || null,
          actorUserId: payload.actorUserId || null,
          actorName: payload.actorName || (payload.actorType === 'SYSTEM' ? 'System' : 'User'),
          actorEmail: payload.actorEmail || null,
          actorType: payload.actorType || 'USER',
          action: payload.action,
          entityType: payload.entityType,
          entityId: payload.entityId || null,
          summary: payload.summary,
          metadataJson: payload.metadata ? JSON.stringify(payload.metadata) : null,
          ipAddress: payload.ipAddress || null,
        },
      });
    } catch {
      // Never break primary business flow if audit write fails
    }
  }
}

@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
