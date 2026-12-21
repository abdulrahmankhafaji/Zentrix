import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  Global,
  Module,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../database/prisma.service';
import { CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { Optional } from '@nestjs/common';
import { NotificationsGateway } from './notifications.gateway';

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    // Absent on serverless hosts, where a persistent socket cannot be held.
    @Optional() private readonly gateway?: NotificationsGateway,
  ) {}

  async createNotification(data: {
    organizationId: string;
    recipientUserId: string;
    category: string;
    title: string;
    body: string;
    entityType?: string;
    entityId?: string;
    actionLabel?: string;
    actionHref?: string;
  }) {
    // The recipient must be an active member of the organization that owns the
    // notification. Without this check a crafted ownerId could push another
    // tenant's data into a user's inbox.
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { organizationId: data.organizationId, userId: data.recipientUserId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!membership) return null;
    const n = await this.prisma.notification.create({ data });
    this.gateway?.emitToUser(data.organizationId, data.recipientUserId, 'notification:new', n);
    return n;
  }

  async list(auth: AuthContext, tab?: string) {
    const where: Record<string, unknown> = {
      organizationId: auth.organizationId,
      recipientUserId: auth.userId,
    };
    if (tab === 'unread') where.readAt = null;
    else if (tab && ['MENTIONS', 'TASKS', 'DEALS', 'SYSTEM'].includes(tab.toUpperCase())) {
      where.category = tab.toUpperCase();
    }
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.notification.count({
        where: { organizationId: auth.organizationId, recipientUserId: auth.userId, readAt: null },
      }),
    ]);
    return { data: items, meta: { unreadCount, total: items.length } };
  }

  async markRead(auth: AuthContext, id: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id, organizationId: auth.organizationId, recipientUserId: auth.userId },
    });
    if (!existing) throw new NotFoundException('Notification not found');
    return this.prisma.notification.update({
      where: { id },
      data: { readAt: new Date() },
    });
  }

  async markAllRead(auth: AuthContext) {
    await this.prisma.notification.updateMany({
      where: { organizationId: auth.organizationId, recipientUserId: auth.userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { ok: true };
  }

  async remove(auth: AuthContext, id: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id, organizationId: auth.organizationId, recipientUserId: auth.userId },
    });
    if (!existing) throw new NotFoundException('Notification not found');
    await this.prisma.notification.delete({ where: { id } });
    return { ok: true };
  }
}

@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly svc: NotificationsService) {}

  @Get()
  @RequirePermissions('notifications.view')
  list(@CurrentAuth() auth: AuthContext, @Query('tab') tab?: string) {
    return this.svc.list(auth, tab);
  }

  @Post(':id/read')
  @RequirePermissions('notifications.manage')
  markRead(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.svc.markRead(auth, id);
  }

  @Post('read-all')
  @RequirePermissions('notifications.manage')
  markAll(@CurrentAuth() auth: AuthContext) {
    return this.svc.markAllRead(auth);
  }

  @Delete(':id')
  @RequirePermissions('notifications.manage')
  remove(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.svc.remove(auth, id);
  }
}

/**
 * Serverless hosts (Vercel) cannot keep a Socket.IO server between invocations,
 * so the gateway is not registered there and notification writes still succeed;
 * clients poll instead. Everything else is unchanged.
 */
const SERVERLESS = Boolean(process.env.VERCEL) || (process.env.SERVERLESS || '').toLowerCase() === 'true';

@Global()
@Module({
  controllers: [NotificationsController],
  // Realtime is attached only when the process can hold a persistent socket.
  providers: [NotificationsService, ...(SERVERLESS ? [] : [NotificationsGateway])],
  exports: [NotificationsService, ...(SERVERLESS ? [] : [NotificationsGateway])],
})
export class NotificationsModule {}
