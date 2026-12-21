import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { PrismaService } from '../../database/prisma.service';
import { hashToken } from '../../common/utils/security.util';
import { SESSION_COOKIE_NAME } from '../../common/guards/auth.guard';

// Socket.IO must use the same explicit origin allowlist as the REST API. A
// wildcard origin with credentials would let any website open an authenticated
// socket on a visitor's behalf.
function socketOrigins(): string[] {
  return (process.env.CORS_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

@WebSocketGateway({
  cors: {
    origin: socketOrigins(),
    credentials: true,
  },
})
export class NotificationsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  constructor(private readonly prisma: PrismaService) {}

  private parseCookie(header?: string): string | null {
    if (!header) return null;
    for (const part of header.split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k === SESSION_COOKIE_NAME) return decodeURIComponent(v.join('='));
    }
    return null;
  }

  async handleConnection(client: Socket) {
    try {
      const cookieToken = this.parseCookie(client.handshake.headers.cookie);
      const authToken = (client.handshake.auth?.token as string) || cookieToken;
      if (!authToken) {
        client.disconnect(true);
        return;
      }
      const session = await this.prisma.session.findUnique({
        where: { tokenHash: hashToken(authToken) },
        include: {
          user: {
            include: {
              platformAdmin: { select: { id: true } },
              memberships: { where: { status: 'ACTIVE' }, include: { organization: { select: { status: true } } } },
            },
          },
        },
      });
      if (!session || session.revokedAt || session.expiresAt < new Date()) {
        client.disconnect(true);
        return;
      }
      const orgId =
        session.activeOrgId || session.user.memberships[0]?.organizationId;
      if (!orgId) {
        client.disconnect(true);
        return;
      }
      const membership = session.user.memberships.find((m) => m.organizationId === orgId);
      if (!membership) {
        client.disconnect(true);
        return;
      }
      // A suspended organization must not receive realtime tenant events.
      if (membership.organization?.status === 'SUSPENDED' && !session.user.platformAdmin) {
        client.disconnect(true);
        return;
      }
      await client.join(`org:${orgId}`);
      await client.join(`user:${orgId}:${session.userId}`);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(_client: Socket) {
    // Socket.IO cleans up rooms automatically
  }

  emitToOrg(organizationId: string, event: string, payload: unknown) {
    this.server?.to(`org:${organizationId}`).emit(event, payload);
  }

  emitToUser(organizationId: string, userId: string, event: string, payload: unknown) {
    this.server?.to(`user:${organizationId}:${userId}`).emit(event, payload);
  }
}
