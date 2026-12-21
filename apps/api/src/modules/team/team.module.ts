import {
  Controller, Get, Post, Patch, Delete, Param, Query, Body, Req, Res, Module, Injectable,
  NotFoundException, BadRequestException, ForbiddenException, ConflictException, GoneException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { throttleLimit, throttleTtl } from '../../common/utils/throttle.util';
import {
  IsString, IsOptional, IsArray, IsEmail, IsNumber, Min, Max, MaxLength, IsIn, MinLength,
} from 'class-validator';
import { Request, Response } from 'express';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { Public, CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { generateOpaqueToken, hashToken, slugify, hashPassword, verifyPassword } from '../../common/utils/security.util';
import { setSessionCookie } from '../../common/utils/cookie.util';
import { appUrl } from '../../common/services/email.service';
import { TenantRefsService } from '../../common/services/tenant-refs.service';
import { PlanLimitsService } from '../../common/services/plan-limits.service';
import { EmailService, buildInvitationEmail } from '../../common/services/email.service';
import { normalizeEmail } from '../../common/utils/prisma.util';
import { round2 } from '../../common/utils/money.util';

const MEMBER_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;

class CreateTeamDto {
  @IsString() @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsString() @MaxLength(60) category?: string;
  @IsOptional() @IsString() teamLeadId?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) revenueTarget?: number;
  @IsOptional() @IsString() @MaxLength(200) tags?: string;
}

class CreateRoleDto {
  @IsString() @MaxLength(80) name: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  @IsArray() @IsString({ each: true }) permissionKeys: string[];
}

class UpdateRolePermsDto {
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  @IsArray() @IsString({ each: true }) permissionKeys: string[];
}

class InviteDto {
  @IsEmail() email: string;
  @IsString() roleId: string;
  @IsOptional() @IsString() @MaxLength(120) teamName?: string;
  @IsOptional() @IsString() @MaxLength(500) message?: string;
}

class UpdateMemberDto {
  @IsOptional() @IsString() roleId?: string;
  @IsOptional() @IsIn(MEMBER_STATUSES as unknown as string[]) status?: string;
}

class AcceptInvitationDto {
  @IsString() @MinLength(10) token: string;
  @IsOptional() @IsString() @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MaxLength(80) lastName?: string;
  @IsString() @MinLength(8) @MaxLength(200) password: string;
}

/** Reserved slugs belong to the provisioned system roles and cannot be reused. */
const RESERVED_ROLE_SLUGS = new Set(['owner', 'admin']);

const INVITE_LOOKUP_LIMIT = throttleLimit('THROTTLE_INVITE_LOOKUP_LIMIT', 20);
const INVITE_ACCEPT_LIMIT = throttleLimit('THROTTLE_INVITE_ACCEPT_LIMIT', 10);
const INVITE_TTL = throttleTtl('THROTTLE_AUTH_TTL_MS', 60_000);

@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly refs: TenantRefsService,
    private readonly planLimits: PlanLimitsService,
    private readonly email: EmailService,
  ) {}

  private async rolePermissions(roleId: string): Promise<string[]> {
    const rows = await this.prisma.rolePermission.findMany({
      where: { roleId },
      include: { permission: { select: { key: true } } },
    });
    return rows.map((r) => r.permission.key);
  }

  /** An actor may only hand out permissions it already holds (owner excepted). */
  private async assertCanGrant(auth: AuthContext, permissionKeys: string[]) {
    if (auth.roleIsSystem && auth.roleSlug === 'owner') return;
    const missing = permissionKeys.filter((k) => !auth.permissions.includes(k));
    if (missing.length > 0) {
      throw new ForbiddenException(
        `You cannot grant permission(s) you do not hold yourself: ${missing.join(', ')}`,
      );
    }
  }

  async listMembers(auth: AuthContext, q: Record<string, string>) {
    const memberships = await this.prisma.organizationMembership.findMany({
      where: { organizationId: auth.organizationId },
      include: {
        user: {
          select: {
            id: true, firstName: true, lastName: true, email: true, jobTitle: true, lastActiveAt: true,
            teamMemberships: { where: { team: { organizationId: auth.organizationId } }, include: { team: { select: { name: true } } } },
          },
        },
        role: { select: { id: true, name: true, slug: true } },
      },
      orderBy: { joinedAt: 'asc' },
    });
    const pendingInvites = await this.prisma.invitation.count({ where: { organizationId: auth.organizationId, status: 'PENDING' } });
    let rows = memberships.map((m) => ({
      id: m.id,
      userId: m.userId,
      name: `${m.user.firstName} ${m.user.lastName}`,
      email: m.user.email,
      jobTitle: m.user.jobTitle,
      roleId: m.roleId,
      roleName: m.role.name,
      roleSlug: m.role.slug,
      teams: m.user.teamMemberships.map((tm) => tm.team.name),
      lastActiveAt: m.user.lastActiveAt,
      joinedAt: m.joinedAt,
      status: m.status,
    }));
    if (q.search?.trim()) {
      const s = q.search.toLowerCase();
      rows = rows.filter((r) => r.name.toLowerCase().includes(s) || r.email.toLowerCase().includes(s));
    }
    if (q.status && q.status !== 'ALL') rows = rows.filter((r) => r.status === q.status);
    return {
      data: rows,
      meta: {
        totalMembers: memberships.length,
        activeMembers: memberships.filter((m) => m.status === 'ACTIVE').length,
        pendingInvitations: pendingInvites,
        suspendedMembers: memberships.filter((m) => m.status === 'SUSPENDED').length,
      },
    };
  }

  async updateMember(auth: AuthContext, membershipId: string, dto: UpdateMemberDto) {
    const target = await this.prisma.organizationMembership.findFirst({
      where: { id: membershipId, organizationId: auth.organizationId },
      include: { role: true },
    });
    if (!target) throw new NotFoundException('Member not found');

    // The role must belong to this organization: without this a member could be
    // pointed at another tenant's role, or at a role that does not exist here.
    if (dto.roleId) await this.refs.assertRole(auth.organizationId, dto.roleId);

    // Protect the last Owner from demotion or suspension.
    if (target.role.isSystem && target.role.slug === 'owner' && (dto.status === 'SUSPENDED' || (dto.roleId && dto.roleId !== target.roleId))) {
      const ownerCount = await this.prisma.organizationMembership.count({
        where: { organizationId: auth.organizationId, role: { isSystem: true, slug: 'owner' }, status: 'ACTIVE' },
      });
      if (ownerCount <= 1) {
        throw new ForbiddenException('Cannot remove or demote the last active Owner');
      }
    }

    if (dto.roleId && dto.roleId !== target.roleId) {
      const nextPermissions = await this.rolePermissions(dto.roleId);
      // No one can promote themselves (or anyone else) above their own authority.
      await this.assertCanGrant(auth, nextPermissions);
    }

    const updated = await this.prisma.organizationMembership.update({
      where: { id: membershipId },
      data: {
        ...(dto.roleId ? { roleId: dto.roleId } : {}),
        ...(dto.status ? { status: dto.status } : {}),
      },
      include: { role: true },
    });
    await this.audit.log({
      organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'UPDATED', entityType: 'Team', entityId: membershipId, summary: `Updated membership (${updated.role.name}, ${updated.status})`,
    });
    return updated;
  }

  async removeMember(auth: AuthContext, membershipId: string) {
    const target = await this.prisma.organizationMembership.findFirst({
      where: { id: membershipId, organizationId: auth.organizationId },
      include: { role: true, user: { select: { email: true, firstName: true, lastName: true } } },
    });
    if (!target) throw new NotFoundException('Member not found');
    if (target.role.isSystem && target.role.slug === 'owner') {
      const owners = await this.prisma.organizationMembership.count({
        where: { organizationId: auth.organizationId, role: { isSystem: true, slug: 'owner' }, status: 'ACTIVE' },
      });
      if (owners <= 1) throw new ForbiddenException('Cannot remove the last Owner');
    }
    await this.prisma.organizationMembership.delete({ where: { id: membershipId } });
    await this.audit.log({
      organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'DELETED', entityType: 'Team', entityId: membershipId,
      summary: `Removed ${target.user.firstName} ${target.user.lastName} (${target.user.email}) from the organization`,
    });
    return { ok: true };
  }

  listTeams(auth: AuthContext) {
    return this.prisma.team.findMany({
      where: { organizationId: auth.organizationId },
      include: {
        teamLead: { select: { id: true, firstName: true, lastName: true } },
        members: { include: { user: { select: { id: true, firstName: true, lastName: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async createTeam(auth: AuthContext, dto: CreateTeamDto) {
    await this.refs.assertRefs(auth.organizationId, [{ kind: 'user', id: dto.teamLeadId }]);
    const team = await this.prisma.team.create({
      data: {
        organizationId: auth.organizationId,
        name: dto.name,
        description: dto.description,
        category: dto.category || 'Sales',
        teamLeadId: dto.teamLeadId || auth.userId,
        revenueTarget: round2(dto.revenueTarget ?? 100000),
        tags: dto.tags,
      },
      include: {
        teamLead: { select: { id: true, firstName: true, lastName: true } },
        members: { include: { user: { select: { id: true, firstName: true, lastName: true } } } },
      },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'CREATED', entityType: 'Team', entityId: team.id, summary: `Created team "${team.name}"` });
    return team;
  }

  async removeTeam(auth: AuthContext, id: string) {
    const t = await this.prisma.team.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!t) throw new NotFoundException('Team not found');
    await this.prisma.team.delete({ where: { id } });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'DELETED', entityType: 'Team', entityId: id, summary: `Deleted team "${t.name}"` });
    return { ok: true };
  }

  async listRoles(auth: AuthContext) {
    const [roles, allPerms] = await Promise.all([
      this.prisma.role.findMany({
        where: { organizationId: auth.organizationId },
        include: {
          permissions: { include: { permission: true } },
          _count: { select: { memberships: true } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { key: 'asc' }] }),
    ]);
    return {
      roles: roles.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        description: r.description,
        isSystem: r.isSystem,
        userCount: r._count.memberships,
        permissionKeys: r.permissions.map((p) => p.permission.key),
      })),
      permissions: allPerms,
    };
  }

  private async uniqueRoleSlug(organizationId: string, name: string): Promise<string> {
    const base = slugify(name);
    if (RESERVED_ROLE_SLUGS.has(base)) {
      throw new BadRequestException(`"${name}" is reserved for a system role. Choose a different name.`);
    }
    let slug = base;
    let attempt = 1;
    while (await this.prisma.role.findFirst({ where: { organizationId, slug }, select: { id: true } })) {
      slug = `${base}-${++attempt}`;
    }
    return slug;
  }

  async createRole(auth: AuthContext, dto: CreateRoleDto) {
    const perms = await this.prisma.permission.findMany({ where: { key: { in: dto.permissionKeys } } });
    const unknown = dto.permissionKeys.filter((k) => !perms.some((p) => p.key === k));
    if (unknown.length > 0) throw new BadRequestException(`Unknown permission key(s): ${unknown.join(', ')}`);
    await this.assertCanGrant(auth, perms.map((p) => p.key));
    const slug = await this.uniqueRoleSlug(auth.organizationId, dto.name);
    const role = await this.prisma.role.create({
      data: {
        organizationId: auth.organizationId,
        name: dto.name,
        slug,
        description: dto.description,
        isSystem: false,
        permissions: { create: perms.map((p) => ({ permissionId: p.id })) },
      },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'CREATED', entityType: 'Role', entityId: role.id, summary: `Created custom role "${role.name}" (${perms.length} permissions)` });
    return role;
  }

  async updateRolePermissions(auth: AuthContext, roleId: string, dto: UpdateRolePermsDto) {
    const role = await this.prisma.role.findFirst({ where: { id: roleId, organizationId: auth.organizationId } });
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem && role.slug === 'owner') {
      throw new ForbiddenException('System Owner role permissions cannot be stripped');
    }
    const isOwnerActor = auth.roleIsSystem && auth.roleSlug === 'owner';
    if (role.isSystem && !isOwnerActor) {
      throw new ForbiddenException('Only an Owner can edit a system role');
    }
    const perms = await this.prisma.permission.findMany({ where: { key: { in: dto.permissionKeys } } });
    const unknown = dto.permissionKeys.filter((k) => !perms.some((p) => p.key === k));
    if (unknown.length > 0) throw new BadRequestException(`Unknown permission key(s): ${unknown.join(', ')}`);
    await this.assertCanGrant(auth, perms.map((p) => p.key));

    let nextName = role.name;
    if (dto.name && dto.name !== role.name) {
      if (RESERVED_ROLE_SLUGS.has(slugify(dto.name))) {
        throw new BadRequestException(`"${dto.name}" is reserved for a system role.`);
      }
      nextName = dto.name;
    }

    await this.prisma.$transaction(async (tx) => {
      if (dto.name || dto.description) {
        await tx.role.update({
          where: { id: roleId },
          data: {
            name: nextName,
            description: dto.description ?? role.description,
            ...(dto.name && dto.name !== role.name && !role.isSystem ? { slug: await this.uniqueRoleSlug(auth.organizationId, dto.name) } : {}),
          },
        });
      }
      await tx.rolePermission.deleteMany({ where: { roleId } });
      if (perms.length) {
        await tx.rolePermission.createMany({ data: perms.map((p) => ({ roleId, permissionId: p.id })) });
      }
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'UPDATED', entityType: 'Role', entityId: roleId, summary: `Updated permissions for role "${role.name}" (${perms.length} keys)` });
    return { ok: true };
  }

  async listInvitations(auth: AuthContext) {
    const items = await this.prisma.invitation.findMany({
      where: { organizationId: auth.organizationId },
      include: {
        role: { select: { id: true, name: true } },
        invitedBy: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return {
      data: items.map(({ tokenHash, ...rest }) => rest),
      meta: {
        total: items.length,
        pending: items.filter((i) => i.status === 'PENDING').length,
        accepted: items.filter((i) => i.status === 'ACCEPTED').length,
        expired: items.filter((i) => i.status === 'EXPIRED' || i.status === 'REVOKED').length,
      },
    };
  }

  async createInvitation(auth: AuthContext, dto: InviteDto) {
    const role = await this.prisma.role.findFirst({ where: { id: dto.roleId, organizationId: auth.organizationId } });
    if (!role) throw new BadRequestException('Invalid role selected');
    await this.assertCanGrant(auth, await this.rolePermissions(role.id));

    const email = normalizeEmail(dto.email);
    const existingMember = await this.prisma.organizationMembership.findFirst({
      where: { organizationId: auth.organizationId, user: { email }, status: 'ACTIVE' },
      select: { id: true },
    });
    if (existingMember) throw new ConflictException('That person is already a member of this organization');

    const pending = await this.prisma.invitation.findFirst({
      where: { organizationId: auth.organizationId, email, status: 'PENDING', expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    if (pending) throw new ConflictException('An invitation for this email is already pending');

    await this.planLimits.assertCanAddMembers(auth.organizationId, 1);

    const rawToken = generateOpaqueToken(24);
    const inv = await this.prisma.invitation.create({
      data: {
        organizationId: auth.organizationId,
        workspaceId: auth.workspaceId,
        email,
        roleId: role.id,
        teamName: dto.teamName || 'Sales Team',
        message: dto.message,
        invitedById: auth.userId,
        tokenHash: hashToken(rawToken),
        expiresAt: new Date(Date.now() + 86400_000 * 7),
        status: 'PENDING',
      },
      include: { role: { select: { name: true } } },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'CREATED', entityType: 'Invitation', entityId: inv.id, summary: `Invited ${inv.email} as ${role.name}` });

    const organization = await this.prisma.organization.findUnique({
      where: { id: auth.organizationId },
      select: { name: true },
    });
    const delivery = await this.email.send(
      buildInvitationEmail({
        to: email,
        organizationName: organization?.name || 'your organization',
        inviterName: `${auth.firstName} ${auth.lastName}`,
        roleName: role.name,
        token: rawToken,
        expiresAt: inv.expiresAt,
      }),
    );
    // The plaintext token is returned exactly once, to the inviter, so the link can
    // be passed on when no email provider is configured. Only the hash is stored.
    return {
      ...inv,
      tokenHash: undefined,
      inviteUrl: `${appUrl()}/accept-invitation?token=${rawToken}`,
      inviteDeliveryStatus: delivery.delivered ? 'EMAIL_SENT' : delivery.reason,
    };
  }

  async resendInvitation(auth: AuthContext, id: string) {
    const inv = await this.prisma.invitation.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!inv) throw new NotFoundException('Invitation not found');
    if (inv.status !== 'PENDING') throw new BadRequestException('Only pending invitations can be resent');
    const rawToken = generateOpaqueToken(24);
    const updated = await this.prisma.invitation.update({
      where: { id },
      data: { tokenHash: hashToken(rawToken), expiresAt: new Date(Date.now() + 86400_000 * 7) },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'UPDATED', entityType: 'Invitation', entityId: id, summary: `Resent invitation to ${inv.email}` });
    const organization = await this.prisma.organization.findUnique({
      where: { id: auth.organizationId },
      select: { name: true },
    });
    const role = await this.prisma.role.findUnique({ where: { id: inv.roleId }, select: { name: true } });
    const delivery = await this.email.send(
      buildInvitationEmail({
        to: inv.email,
        organizationName: organization?.name || 'your organization',
        inviterName: `${auth.firstName} ${auth.lastName}`,
        roleName: role?.name || 'member',
        token: rawToken,
        expiresAt: updated.expiresAt,
      }),
    );
    return {
      ...updated,
      tokenHash: undefined,
      inviteUrl: `${appUrl()}/accept-invitation?token=${rawToken}`,
      inviteDeliveryStatus: delivery.delivered ? 'EMAIL_SENT' : delivery.reason,
    };
  }

  async revokeInvitation(auth: AuthContext, id: string) {
    const inv = await this.prisma.invitation.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!inv) throw new NotFoundException('Invitation not found');
    const updated = await this.prisma.invitation.update({ where: { id }, data: { status: 'REVOKED', revokedAt: new Date() } });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'DELETED', entityType: 'Invitation', entityId: id, summary: `Revoked invitation to ${inv.email}` });
    return updated;
  }

  /** Public: inspect an invitation before showing the accept form. */
  async lookupInvitation(token: string) {
    const inv = await this.prisma.invitation.findUnique({
      where: { tokenHash: hashToken(token) },
      include: {
        organization: { select: { name: true, logoUrl: true } },
        role: { select: { name: true } },
        invitedBy: { select: { firstName: true, lastName: true } },
      },
    });
    if (!inv) throw new NotFoundException('This invitation link is not valid');
    const expired = inv.expiresAt.getTime() < Date.now();
    if (inv.status === 'REVOKED') throw new GoneException('This invitation was revoked');
    if (inv.status === 'ACCEPTED') throw new GoneException('This invitation has already been accepted');
    if (expired) {
      if (inv.status === 'PENDING') {
        await this.prisma.invitation.update({ where: { id: inv.id }, data: { status: 'EXPIRED' } });
      }
      throw new GoneException('This invitation has expired');
    }
    const account = await this.prisma.user.findUnique({ where: { email: inv.email }, select: { id: true } });
    return {
      organizationName: inv.organization.name,
      organizationLogoUrl: inv.organization.logoUrl,
      roleName: inv.role.name,
      email: inv.email,
      invitedByName: inv.invitedBy ? `${inv.invitedBy.firstName} ${inv.invitedBy.lastName}` : 'An administrator',
      expiresAt: inv.expiresAt,
      hasExistingAccount: Boolean(account),
      message: inv.message,
    };
  }

  /**
   * Public: accept an invitation. A new person sets a password and is signed in;
   * an existing account must present its current password so an invitation link
   * alone can never take over an account.
   */
  async acceptInvitation(dto: AcceptInvitationDto, ipAddress: string | null, userAgent: string | null, res: Response) {
    const inv = await this.prisma.invitation.findUnique({
      where: { tokenHash: hashToken(dto.token) },
      include: { organization: true, role: true },
    });
    if (!inv) throw new NotFoundException('This invitation link is not valid');
    if (inv.status === 'REVOKED') throw new GoneException('This invitation was revoked');
    if (inv.status === 'ACCEPTED') throw new GoneException('This invitation has already been accepted');
    if (inv.expiresAt.getTime() < Date.now()) {
      await this.prisma.invitation.update({ where: { id: inv.id }, data: { status: 'EXPIRED' } });
      throw new GoneException('This invitation has expired');
    }
    if (inv.organization.status === 'SUSPENDED' || inv.organization.status === 'ARCHIVED') {
      throw new ForbiddenException('This organization is not accepting new members');
    }

    const email = normalizeEmail(inv.email);
    const existingUser = await this.prisma.user.findUnique({ where: { email } });
    if (existingUser && !verifyPassword(dto.password, existingUser.passwordHash)) {
      throw new ForbiddenException('An account with this email already exists. Sign in with its password to accept.');
    }

    await this.planLimits.assertSeatAvailableForAccept(inv.organizationId, inv.id);

    const result = await this.prisma.$transaction(async (tx) => {
      const user =
        existingUser ||
        (await tx.user.create({
          data: {
            firstName: (dto.firstName || email.split('@')[0]).trim(),
            lastName: (dto.lastName || '').trim() || '-',
            email,
            passwordHash: hashPassword(dto.password),
            status: 'ACTIVE',
            lastActiveAt: new Date(),
          },
        }));

      const alreadyMember = await tx.organizationMembership.findUnique({
        where: { organizationId_userId: { organizationId: inv.organizationId, userId: user.id } },
      });
      const membership = alreadyMember
        ? await tx.organizationMembership.update({
            where: { id: alreadyMember.id },
            data: { roleId: inv.roleId, status: 'ACTIVE' },
          })
        : await tx.organizationMembership.create({
            data: {
              organizationId: inv.organizationId,
              userId: user.id,
              roleId: inv.roleId,
              status: 'ACTIVE',
              invitedById: inv.invitedById,
            },
          });

      await tx.invitation.update({
        where: { id: inv.id },
        data: { status: 'ACCEPTED', acceptedAt: new Date() },
      });

      const workspace = inv.workspaceId
        ? await tx.workspace.findFirst({ where: { id: inv.workspaceId, organizationId: inv.organizationId, status: 'ACTIVE' } })
        : await tx.workspace.findFirst({ where: { organizationId: inv.organizationId, status: 'ACTIVE' } });

      const rawSession = generateOpaqueToken(32);
      await tx.session.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(rawSession),
          activeOrgId: inv.organizationId,
          activeWorkspaceId: workspace?.id || null,
          ipAddress,
          userAgent: userAgent?.slice(0, 200),
          expiresAt: new Date(Date.now() + 86400_000 * 7),
        },
      });

      return { user, membership, sessionToken: rawSession, workspace };
    });

    setSessionCookie(res, result.sessionToken, 7);
    await this.audit.log({
      organizationId: inv.organizationId,
      actorUserId: result.user.id,
      actorName: `${result.user.firstName} ${result.user.lastName}`,
      actorEmail: result.user.email,
      action: 'CREATED',
      entityType: 'Team',
      entityId: result.membership.id,
      summary: `${result.user.firstName} ${result.user.lastName} accepted an invitation as ${inv.role.name}`,
      ipAddress,
    });

    return {
      ok: true,
      organizationId: inv.organizationId,
      workspaceId: result.workspace?.id || null,
      role: { id: inv.role.id, name: inv.role.name, slug: inv.role.slug },
      redirectTo: '/dashboard',
    };
  }
}

@ApiTags('Team, Roles & Invitations')
@Controller()
export class TeamController {
  constructor(private readonly svc: TeamService) {}

  @Get('team/members') @RequirePermissions('team.view') listMembers(@CurrentAuth() auth: AuthContext, @Query() q: Record<string, string>) { return this.svc.listMembers(auth, q); }
  @Patch('team/members/:id') @RequirePermissions('team.manage') updateMember(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: UpdateMemberDto) { return this.svc.updateMember(auth, id, dto); }
  @Delete('team/members/:id') @RequirePermissions('team.manage') removeMember(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.removeMember(auth, id); }

  @Get('teams') @RequirePermissions('team.view') listTeams(@CurrentAuth() auth: AuthContext) { return this.svc.listTeams(auth); }
  @Post('teams') @RequirePermissions('team.manage') createTeam(@CurrentAuth() auth: AuthContext, @Body() dto: CreateTeamDto) { return this.svc.createTeam(auth, dto); }
  @Delete('teams/:id') @RequirePermissions('team.manage') removeTeam(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.removeTeam(auth, id); }

  @Get('roles') @RequirePermissions('roles.view') listRoles(@CurrentAuth() auth: AuthContext) { return this.svc.listRoles(auth); }
  @Post('roles') @RequirePermissions('roles.manage') createRole(@CurrentAuth() auth: AuthContext, @Body() dto: CreateRoleDto) { return this.svc.createRole(auth, dto); }
  @Patch('roles/:id') @RequirePermissions('roles.manage') updateRole(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: UpdateRolePermsDto) { return this.svc.updateRolePermissions(auth, id, dto); }

  @Get('invitations') @RequirePermissions('invitations.view') listInv(@CurrentAuth() auth: AuthContext) { return this.svc.listInvitations(auth); }
  @Post('invitations') @RequirePermissions('invitations.create') createInv(@CurrentAuth() auth: AuthContext, @Body() dto: InviteDto) { return this.svc.createInvitation(auth, dto); }
  @Post('invitations/:id/resend') @RequirePermissions('invitations.resend') resendInv(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.resendInvitation(auth, id); }
  @Post('invitations/:id/revoke') @RequirePermissions('invitations.revoke') revokeInv(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.revokeInvitation(auth, id); }

  // Public invitation endpoints: the recipient has no session yet.
  @Public()
  @Throttle({ default: { limit: INVITE_LOOKUP_LIMIT, ttl: INVITE_TTL } })
  @Get('invitations/lookup/:token')
  lookup(@Param('token') token: string) {
    return this.svc.lookupInvitation(token);
  }

  @Public()
  @Throttle({ default: { limit: INVITE_ACCEPT_LIMIT, ttl: INVITE_TTL } })
  @Post('invitations/accept')
  accept(
    @Body() dto: AcceptInvitationDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.svc.acceptInvitation(dto, req.ip || null, req.headers?.['user-agent'] || null, res);
  }
}

@Module({ controllers: [TeamController], providers: [TeamService] })
export class TeamModule {}
