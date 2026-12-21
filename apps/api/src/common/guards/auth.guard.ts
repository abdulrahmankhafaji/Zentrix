import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../database/prisma.service';
import { IS_PUBLIC_KEY, AuthContext } from '../decorators/auth.decorators';
import { hashToken } from '../utils/security.util';

export const SESSION_COOKIE_NAME = 'zentrix_session';

/**
 * What an enrolment-only session may still call: the 2FA enrolment endpoints,
 * the profile read that the UI needs, and logout.
 */
const ENROLMENT_ONLY_PATHS = [
  '/auth/2fa/status',
  '/auth/2fa/setup',
  '/auth/2fa/enable',
  '/auth/me',
  '/auth/logout',
];

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    const rawToken =
      req.cookies?.[SESSION_COOKIE_NAME] ||
      (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : null);

    if (!rawToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const tokenHash = hashToken(rawToken);
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            platformAdmin: true,
            memberships: {
              where: { status: 'ACTIVE' },
              include: {
                role: {
                  include: {
                    permissions: { include: { permission: true } },
                  },
                },
                organization: true,
              },
              orderBy: { joinedAt: 'asc' },
            },
          },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Session expired or invalid');
    }

    if (session.user.status !== 'ACTIVE') {
      throw new ForbiddenException('Account is suspended');
    }

    // A session issued only so the member can satisfy an organization's 2FA
    // requirement may do exactly that, and nothing else.
    if (session.enrolmentOnly) {
      const path = String(req.originalUrl || req.url || '').split('?')[0];
      const allowed = ENROLMENT_ONLY_PATHS.some((p) => path.endsWith(p));
      if (!allowed) {
        throw new ForbiddenException({
          message: 'Your organization requires two-factor authentication. Enrol to continue.',
          error: 'TWO_FACTOR_ENROLMENT_REQUIRED',
        });
      }
    }

    // Derive active tenant strictly from DB session + verified membership (NEVER trust client org header/body!)
    let membership =
      (session.activeOrgId
        ? session.user.memberships.find((m) => m.organizationId === session.activeOrgId)
        : null) || session.user.memberships[0];

    if (!membership && !session.user.platformAdmin) {
      throw new ForbiddenException('No active organization membership found');
    }

    if (
      membership &&
      ['SUSPENDED', 'ARCHIVED'].includes(membership.organization.status) &&
      !session.user.platformAdmin
    ) {
      throw new ForbiddenException(
        membership.organization.status === 'SUSPENDED'
          ? 'Organization is currently suspended'
          : 'Organization has been archived',
      );
    }

    // Verify workspace belongs to active organization
    let activeWorkspaceId: string | null = session.activeWorkspaceId;
    if (membership && activeWorkspaceId) {
      const ws = await this.prisma.workspace.findFirst({
        where: { id: activeWorkspaceId, organizationId: membership.organizationId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!ws) activeWorkspaceId = null;
    }

    const auth: AuthContext = {
      sessionId: session.id,
      userId: session.user.id,
      email: session.user.email,
      firstName: session.user.firstName,
      lastName: session.user.lastName,
      organizationId: membership?.organizationId || '',
      workspaceId: activeWorkspaceId,
      roleId: membership?.roleId || '',
      roleSlug: membership?.role.slug || (session.user.platformAdmin ? 'platform_admin' : ''),
      roleName: membership?.role.name || (session.user.platformAdmin ? 'Platform Super Admin' : ''),
      roleIsSystem: Boolean(membership?.role.isSystem),
      permissions: membership
        ? membership.role.permissions.map((rp) => rp.permission.key)
        : [],
      isPlatformAdmin: Boolean(session.user.platformAdmin),
    };

    req.auth = auth;

    // Best-effort lastSeen update without blocking request
    void this.prisma.session
      .update({
        where: { id: session.id },
        data: { lastSeenAt: new Date() },
      })
      .catch(() => undefined);

    return true;
  }
}
