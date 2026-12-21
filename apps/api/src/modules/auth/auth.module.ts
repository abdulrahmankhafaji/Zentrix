import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Req,
  Res,
  Param,
  Module,
  Injectable,
  BadRequestException,
  UnauthorizedException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { throttleLimit, throttleTtl } from '../../common/utils/throttle.util';
import { IsEmail, IsString, MinLength, IsOptional, IsBoolean, IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { Response, Request } from 'express';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { Public, CurrentAuth, AuthContext } from '../../common/decorators/auth.decorators';
import { SESSION_COOKIE_NAME } from '../../common/guards/auth.guard';
import { setSessionCookie, clearSessionCookie } from '../../common/utils/cookie.util';
import {
  hashPassword,
  verifyPassword,
  generateOpaqueToken,
  hashToken,
  slugify,
} from '../../common/utils/security.util';
import { DEFAULT_ROLE_MATRIX } from '../../common/permissions.constants';
import { EmailService, buildPasswordResetEmail, buildSecurityNoticeEmail } from '../../common/services/email.service';
import { generateTotpSecret, verifyTotp, otpauthUrl, generateRecoveryCodes } from '../../common/utils/totp.util';

const LOGIN_LIMIT = throttleLimit('THROTTLE_LOGIN_LIMIT', 10);
const REGISTER_LIMIT = throttleLimit('THROTTLE_REGISTER_LIMIT', 5);
const FORGOT_LIMIT = throttleLimit('THROTTLE_FORGOT_LIMIT', 5);
const RESET_LIMIT = throttleLimit('THROTTLE_RESET_LIMIT', 10);
const AUTH_TTL = throttleTtl('THROTTLE_AUTH_TTL_MS', 60_000);

// Used only to keep the failed-login code path as slow as a real verification.
const DUMMY_PASSWORD_HASH = hashPassword(generateOpaqueToken(24));

class LoginDto {
  @IsEmail() email: string;
  @IsString() @MinLength(1) password: string;
  @IsOptional() @IsBoolean() rememberMe?: boolean;
  /** TOTP code or single-use recovery code; required once 2FA is enabled. */
  @IsOptional() @IsString() twoFactorCode?: string;
}

class TwoFactorSetupDto {
  @IsString() @MinLength(1) password: string;
}

class TwoFactorCodeDto {
  @IsString() @MinLength(1) code: string;
}

class TwoFactorDisableDto {
  @IsString() @MinLength(1) password: string;
  @IsString() @MinLength(1) code: string;
}

class RegisterDto {
  @IsString() @MinLength(1) firstName: string;
  @IsString() @MinLength(1) lastName: string;
  @IsEmail() email: string;
  @IsString() @MinLength(1) companyName: string;
  @IsString() @MinLength(8) password: string;
  @IsOptional() @IsString() confirmPassword?: string;
}

class ForgotDto {
  @IsEmail() email: string;
}

class ResetDto {
  @IsString() @MinLength(10) token: string;
  @IsString() @MinLength(8) password: string;
}

class InviteRowDto {
  @IsEmail() email: string;
  @IsString() role: string;
}

class OnboardingDto {
  @IsString() @MinLength(2) organizationName: string;
  @IsOptional() @IsString() industry?: string;
  @IsOptional() @IsString() website?: string;
  @IsOptional() @IsString() companySize?: string;
  @IsOptional() @IsString() country?: string;
  @IsOptional() @IsString() timezone?: string;
  @IsString() @MinLength(2) workspaceName: string;
  @IsOptional() @IsString() workspaceSlug?: string;
  @IsOptional() @IsString() workspaceDescription?: string;
  @IsOptional() @IsString() userRole?: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => InviteRowDto) invitations?: InviteRowDto[];
}

class ProfileUpdateDto {
  @IsOptional() @IsString() firstName?: string;
  @IsOptional() @IsString() lastName?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() jobTitle?: string;
  @IsOptional() @IsString() bio?: string;
  @IsOptional() @IsString() language?: string;
  @IsOptional() @IsString() timezone?: string;
  @IsOptional() @IsString() dateFormat?: string;
  @IsOptional() @IsString() theme?: string;
}

class ChangePasswordDto {
  @IsString() currentPassword: string;
  @IsString() @MinLength(8) newPassword: string;
}

class SwitchOrgDto {
  @IsString() organizationId: string;
}

class SwitchWorkspaceDto {
  @IsString() workspaceId: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
  ) {}

  private async provisionOrgDefaults(tx: any, orgId: string, ownerUserId: string, workspaceName: string, workspaceSlug?: string, workspaceDescription?: string) {
    const allPerms = await tx.permission.findMany();
    const permMap = new Map<string, string>(allPerms.map((p: any) => [p.key, p.id]));
    const roles: Record<string, string> = {};
    for (const [slug, def] of Object.entries(DEFAULT_ROLE_MATRIX)) {
      const role = await tx.role.create({
        data: {
          organizationId: orgId,
          slug,
          name: def.name,
          description: def.description,
          isSystem: slug === 'owner' || slug === 'admin',
        },
      });
      roles[slug] = role.id;
      for (const k of def.permissions) {
        const pid = permMap.get(k);
        if (pid) {
          await tx.rolePermission.create({ data: { roleId: role.id, permissionId: pid } });
        }
      }
    }
    await tx.organizationMembership.create({
      data: { organizationId: orgId, userId: ownerUserId, roleId: roles.owner, status: 'ACTIVE' },
    });
    const ws = await tx.workspace.create({
      data: {
        organizationId: orgId,
        name: workspaceName,
        slug: slugify(workspaceSlug || workspaceName),
        description: workspaceDescription || 'Default workspace',
      },
    });
    await tx.pipeline.create({
      data: {
        organizationId: orgId,
        workspaceId: ws.id,
        name: 'Primary Pipeline',
        isDefault: true,
        stages: {
          create: [
            { name: 'New Lead', slug: 'new-lead', sortOrder: 1, category: 'OPEN', probability: 15, color: '#3B82F6' },
            { name: 'Contacted', slug: 'contacted', sortOrder: 2, category: 'OPEN', probability: 30, color: '#8B5CF6' },
            { name: 'Qualified', slug: 'qualified', sortOrder: 3, category: 'OPEN', probability: 50, color: '#06B6D4' },
            { name: 'Proposal', slug: 'proposal', sortOrder: 4, category: 'OPEN', probability: 70, color: '#F59E0B' },
            { name: 'Negotiation', slug: 'negotiation', sortOrder: 5, category: 'OPEN', probability: 85, color: '#F43F5E' },
            { name: 'Won', slug: 'won', sortOrder: 6, category: 'WON', probability: 100, color: '#10B981' },
            { name: 'Lost', slug: 'lost', sortOrder: 7, category: 'LOST', probability: 0, color: '#DC2626' },
          ],
        },
      },
    });
    const starter = await tx.subscriptionPlan.findFirst({ where: { slug: 'starter' } });
    if (starter) {
      await tx.subscription.create({
        data: {
          organizationId: orgId,
          planId: starter.id,
          provider: 'SANDBOX',
          billingCycle: 'MONTHLY',
          status: 'TRIALING',
          currentPeriodEnd: new Date(Date.now() + 86400_000 * 14),
        },
      });
    }
    return { ws, roles };
  }

  async register(dto: RegisterDto, req: Request, res: Response) {
    const email = dto.email.trim().toLowerCase();
    if (dto.confirmPassword && dto.confirmPassword !== dto.password) {
      throw new BadRequestException('Passwords do not match');
    }
    const exists = await this.prisma.user.findUnique({ where: { email } });
    if (exists) throw new ConflictException('An account with this email already exists');

    const baseSlug = slugify(dto.companyName);
    const uniqueSlug = `${baseSlug}-${generateOpaqueToken(2)}`;

    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          email,
          passwordHash: hashPassword(dto.password),
          jobTitle: 'Founder / Owner',
          status: 'ACTIVE',
          lastActiveAt: new Date(),
        },
      });
      const org = await tx.organization.create({
        data: { name: dto.companyName.trim(), slug: uniqueSlug, status: 'TRIAL' },
      });
      const { ws } = await this.provisionOrgDefaults(tx, org.id, user.id, 'Main Workspace', 'main-workspace');
      const token = generateOpaqueToken(32);
      await tx.session.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          activeOrgId: org.id,
          activeWorkspaceId: ws.id,
          ipAddress: req.ip,
          userAgent: req.headers['user-agent']?.slice(0, 200),
          expiresAt: new Date(Date.now() + 86400_000 * 7),
        },
      });
      return { user, org, ws, token };
    });

    setSessionCookie(res, result.token, 7);
    await this.audit.log({
      organizationId: result.org.id,
      workspaceId: result.ws.id,
      actorUserId: result.user.id,
      actorName: `${result.user.firstName} ${result.user.lastName}`,
      actorEmail: result.user.email,
      action: 'CREATED',
      entityType: 'Auth',
      summary: 'User registered and created initial organization & workspace',
      ipAddress: req.ip,
    });

    return {
      user: {
        id: result.user.id,
        firstName: result.user.firstName,
        lastName: result.user.lastName,
        email: result.user.email,
      },
      organization: { id: result.org.id, name: result.org.name, slug: result.org.slug },
      workspace: { id: result.ws.id, name: result.ws.name, slug: result.ws.slug },
      emailVerificationStatus: 'EMAIL_PROVIDER_NOT_CONFIGURED_DEV',
    };
  }

  async login(dto: LoginDto, req: Request, res: Response) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        platformAdmin: true,
        memberships: { where: { status: 'ACTIVE' }, include: { organization: true }, orderBy: { joinedAt: 'asc' } },
      },
    });
    // Hash a candidate even when the account does not exist so the response time
    // does not reveal whether an email is registered.
    const storedHash = user?.passwordHash || DUMMY_PASSWORD_HASH;
    const passwordOk = verifyPassword(dto.password, storedHash);
    if (!user || !passwordOk) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException('Account is suspended');
    }
    // Second factor. No session is created until this passes, so a password on
    // its own can never produce an authenticated session for a 2FA account.
    if (user.twoFactorEnabled) {
      const submitted = (dto.twoFactorCode || '').replace(/\s+/g, '');
      if (!submitted) {
        // The filter turns `error` into the response `code`, which is what the
        // client keys off to reveal the code field. No session exists yet.
        throw new UnauthorizedException({ message: 'Two-factor code required', error: 'TWO_FACTOR_REQUIRED' });
      }
      const accepted = await this.consumeSecondFactor(user.id, user.twoFactorSecret, user.twoFactorRecoveryCodes, submitted);
      if (!accepted) throw new UnauthorizedException('Invalid two-factor code');
    }
    const firstOrg = user.memberships[0]?.organization;
    const firstWs = firstOrg
      ? await this.prisma.workspace.findFirst({ where: { organizationId: firstOrg.id, status: 'ACTIVE' } })
      : null;

    const days = dto.rememberMe ? 30 : 7;
    const token = generateOpaqueToken(32);
    // An organization can require 2FA. A member who has not enrolled yet still
    // gets a session, but a restricted one that can only enrol: locking them out
    // of the account entirely would leave no way to comply.
    const requiresEnrolment =
      !user.twoFactorEnabled && user.memberships.some((m) => m.organization?.require2FA);
    await this.prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        activeOrgId: firstOrg?.id || null,
        activeWorkspaceId: firstWs?.id || null,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent']?.slice(0, 200),
        expiresAt: new Date(Date.now() + 86400_000 * days),
        enrolmentOnly: requiresEnrolment,
      },
    });
    await this.prisma.user.update({ where: { id: user.id }, data: { lastActiveAt: new Date() } });
    setSessionCookie(res, token, days);

    if (firstOrg) {
      await this.audit.log({
        organizationId: firstOrg.id,
        actorUserId: user.id,
        actorName: `${user.firstName} ${user.lastName}`,
        actorEmail: user.email,
        action: 'LOGIN',
        entityType: 'Auth',
        summary: `${user.firstName} ${user.lastName} signed in`,
        ipAddress: req.ip,
      });
    }

    return {
      ok: true,
      isPlatformAdmin: Boolean(user.platformAdmin),
      twoFactorEnrolmentRequired: requiresEnrolment,
      redirectTo: requiresEnrolment
        ? '/settings/security?enrol2fa=required'
        : user.platformAdmin && !firstOrg
          ? '/super-admin/dashboard'
          : '/dashboard',
    };
  }

  /**
   * A second factor is either the current TOTP code or a recovery code. A
   * recovery code is consumed on use, so a leaked list cannot be replayed.
   */
  private async consumeSecondFactor(
    userId: string,
    secret: string | null,
    recoveryJson: string | null,
    submitted: string,
  ): Promise<boolean> {
    if (secret && verifyTotp(secret, submitted)) return true;
    const stored: string[] = recoveryJson ? (JSON.parse(recoveryJson) as string[]) : [];
    const hashed = hashToken(submitted.toLowerCase());
    if (!stored.includes(hashed)) return false;
    await this.prisma.user.update({
      where: { id: userId },
      data: { twoFactorRecoveryCodes: JSON.stringify(stored.filter((h) => h !== hashed)) },
    });
    return true;
  }

  private async assertPassword(userId: string, password: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw new UnauthorizedException('Password is incorrect');
    }
  }

  async twoFactorStatus(auth: AuthContext) {
    const user = await this.prisma.user.findUnique({
      where: { id: auth.userId },
      select: { twoFactorEnabled: true, twoFactorConfirmedAt: true },
    });
    return { enabled: Boolean(user?.twoFactorEnabled), confirmedAt: user?.twoFactorConfirmedAt || null };
  }

  /**
   * Start enrolment: mint a secret and recovery codes. Nothing is enforced until
   * the user proves they can generate a code, so a failed enrolment cannot lock
   * an account out.
   */
  async twoFactorSetup(auth: AuthContext, dto: TwoFactorSetupDto) {
    await this.assertPassword(auth.userId, dto.password);
    const user = await this.prisma.user.findUnique({ where: { id: auth.userId } });
    if (!user) throw new UnauthorizedException('Session is no longer valid');
    if (user.twoFactorEnabled) throw new BadRequestException('Two-factor authentication is already enabled');
    const secret = generateTotpSecret();
    const recoveryCodes = generateRecoveryCodes();
    await this.prisma.user.update({
      where: { id: auth.userId },
      data: {
        twoFactorSecret: secret,
        twoFactorRecoveryCodes: JSON.stringify(recoveryCodes.map((c) => hashToken(c.toLowerCase()))),
      },
    });
    return {
      secret,
      otpauthUrl: otpauthUrl('ZENTRIX CRM', user.email, secret),
      recoveryCodes,
      enabled: false,
    };
  }

  async twoFactorEnable(auth: AuthContext, dto: TwoFactorCodeDto) {
    const user = await this.prisma.user.findUnique({ where: { id: auth.userId } });
    if (!user) throw new UnauthorizedException('Session is no longer valid');
    if (user.twoFactorEnabled) throw new BadRequestException('Two-factor authentication is already enabled');
    if (!user.twoFactorSecret) throw new BadRequestException('Start two-factor setup before confirming it');
    if (!verifyTotp(user.twoFactorSecret, dto.code)) throw new BadRequestException('That code is not valid');
    await this.prisma.user.update({
      where: { id: auth.userId },
      data: { twoFactorEnabled: true, twoFactorConfirmedAt: new Date() },
    });
    // Enrolling lifts the enrolment-only restriction on this account's sessions.
    await this.prisma.session.updateMany({
      where: { userId: auth.userId, enrolmentOnly: true, revokedAt: null },
      data: { enrolmentOnly: false },
    });
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: user.id,
      actorName: `${user.firstName} ${user.lastName}`,
      actorEmail: user.email,
      action: 'TWO_FACTOR_ENABLED',
      entityType: 'Auth',
      summary: `${user.firstName} ${user.lastName} enabled two-factor authentication`,
    });
    void this.email.send(
      buildSecurityNoticeEmail({
        to: user.email,
        name: user.firstName,
        message: 'Two-factor authentication was turned on for your account.',
      }),
    ).catch(() => undefined);
    return { ok: true, enabled: true };
  }

  async twoFactorDisable(auth: AuthContext, dto: TwoFactorDisableDto) {
    await this.assertPassword(auth.userId, dto.password);
    const user = await this.prisma.user.findUnique({ where: { id: auth.userId } });
    if (!user) throw new UnauthorizedException('Session is no longer valid');
    if (!user.twoFactorEnabled) throw new BadRequestException('Two-factor authentication is not enabled');
    const accepted = await this.consumeSecondFactor(user.id, user.twoFactorSecret, user.twoFactorRecoveryCodes, dto.code);
    if (!accepted) throw new BadRequestException('That code is not valid');
    await this.prisma.user.update({
      where: { id: auth.userId },
      data: {
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorRecoveryCodes: null,
        twoFactorConfirmedAt: null,
      },
    });
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: user.id,
      actorName: `${user.firstName} ${user.lastName}`,
      actorEmail: user.email,
      action: 'TWO_FACTOR_DISABLED',
      entityType: 'Auth',
      summary: `${user.firstName} ${user.lastName} disabled two-factor authentication`,
    });
    return { ok: true, enabled: false };
  }

  async logout(auth: AuthContext | undefined, req: Request, res: Response) {
    const raw = req.cookies?.[SESSION_COOKIE_NAME];
    if (raw) {
      await this.prisma.session.updateMany({
        where: { tokenHash: hashToken(raw) },
        data: { revokedAt: new Date() },
      });
    }
    clearSessionCookie(res);
    void auth;
    return { ok: true };
  }

  async me(auth: AuthContext) {
    const user = await this.prisma.user.findUnique({
      where: { id: auth.userId },
      select: {
        id: true, firstName: true, lastName: true, email: true, phone: true,
        jobTitle: true, bio: true, avatarUrl: true, language: true, timezone: true,
        dateFormat: true, theme: true, twoFactorEnabled: true, emailVerifiedAt: true,
        memberships: {
          where: { status: 'ACTIVE' },
          include: {
            organization: { select: { id: true, name: true, slug: true, logoUrl: true, defaultCurrency: true, brandColor: true, status: true } },
            role: { select: { id: true, name: true, slug: true } },
          },
        },
        platformAdmin: { select: { level: true } },
      },
    });
    if (!user) throw new UnauthorizedException();
    const workspaces = auth.organizationId
      ? await this.prisma.workspace.findMany({
          where: { organizationId: auth.organizationId, status: 'ACTIVE' },
          select: { id: true, name: true, slug: true, currency: true, timezone: true, visibility: true },
        })
      : [];
    const unreadNotifications = auth.organizationId
      ? await this.prisma.notification.count({
          where: { organizationId: auth.organizationId, recipientUserId: auth.userId, readAt: null },
        })
      : 0;
    return {
      user: {
        ...user,
        memberships: undefined,
        platformAdmin: undefined,
      },
      activeOrganizationId: auth.organizationId,
      activeWorkspaceId: auth.workspaceId,
      role: { id: auth.roleId, slug: auth.roleSlug, name: auth.roleName },
      permissions: auth.permissions,
      isPlatformAdmin: auth.isPlatformAdmin,
      organizations: user.memberships.map((m) => ({ ...m.organization, roleName: m.role.name, roleSlug: m.role.slug })),
      workspaces,
      unreadNotifications,
    };
  }

  async forgotPassword(dto: ForgotDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    // Always return identical generic message to prevent email enumeration
    if (user) {
      const raw = generateOpaqueToken(24);
      await this.prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(raw),
          expiresAt: new Date(Date.now() + 3600_000),
        },
      });
      // The token is only ever placed in the email. With no provider configured
      // nothing is delivered and the response stays generic (no enumeration).
      await this.email.send(
        buildPasswordResetEmail({
          to: email,
          token: raw,
          expiresAt: new Date(Date.now() + 3600_000),
        }),
      );
    }
    return {
      ok: true,
      message: 'If an account exists for that email address, a password reset link has been prepared.',
    };
  }

  async resetPassword(dto: ResetDto) {
    const tokenHash = hashToken(dto.token);
    const rec = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!rec || rec.usedAt || rec.expiresAt < new Date()) {
      throw new BadRequestException('Reset token is invalid or expired');
    }
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: rec.userId }, data: { passwordHash: hashPassword(dto.password) } }),
      this.prisma.passwordResetToken.update({ where: { id: rec.id }, data: { usedAt: new Date() } }),
      this.prisma.session.updateMany({ where: { userId: rec.userId }, data: { revokedAt: new Date() } }),
    ]);
    return { ok: true };
  }

  async completeOnboarding(auth: AuthContext, dto: OnboardingDto) {
    // Registration already provisions an organization and a default workspace.
    // Allowing a second call would silently create a duplicate organization, so
    // onboarding is only available to an account that has no membership yet.
    const existing = await this.prisma.organizationMembership.count({
      where: { userId: auth.userId, status: 'ACTIVE' },
    });
    if (existing > 0) {
      throw new ConflictException('This account already belongs to an organization');
    }
    const slug = `${slugify(dto.organizationName)}-${generateOpaqueToken(2)}`;
    const result = await this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: dto.organizationName.trim(),
          slug,
          industry: dto.industry,
          website: dto.website,
          companySize: dto.companySize,
          country: dto.country || 'United States',
          timezone: dto.timezone || 'UTC',
          status: 'TRIAL',
        },
      });
      const { ws, roles } = await this.provisionOrgDefaults(
        tx,
        org.id,
        auth.userId,
        dto.workspaceName.trim(),
        dto.workspaceSlug,
        dto.workspaceDescription,
      );
      if (dto.userRole) {
        await tx.user.update({ where: { id: auth.userId }, data: { jobTitle: dto.userRole } });
      }
      if (dto.invitations?.length) {
        for (const inv of dto.invitations.slice(0, 20)) {
          const rSlug = inv.role.toLowerCase().includes('admin')
            ? 'admin'
            : inv.role.toLowerCase().includes('manager')
            ? 'sales_manager'
            : inv.role.toLowerCase().includes('view')
            ? 'viewer'
            : 'sales_rep';
          await tx.invitation.create({
            data: {
              organizationId: org.id,
              workspaceId: ws.id,
              email: inv.email.toLowerCase().trim(),
              roleId: roles[rSlug] || roles.sales_rep,
              invitedById: auth.userId,
              tokenHash: hashToken(generateOpaqueToken()),
              expiresAt: new Date(Date.now() + 86400_000 * 7),
              status: 'PENDING',
            },
          });
        }
      }
      await tx.session.update({
        where: { id: auth.sessionId },
        data: { activeOrgId: org.id, activeWorkspaceId: ws.id },
      });
      return { org, ws };
    });
    return result;
  }

  async switchOrg(auth: AuthContext, organizationId: string) {
    const member = await this.prisma.organizationMembership.findFirst({
      where: { userId: auth.userId, organizationId, status: 'ACTIVE' },
    });
    if (!member) throw new ForbiddenException('You are not a member of this organization');
    const ws = await this.prisma.workspace.findFirst({ where: { organizationId, status: 'ACTIVE' } });
    await this.prisma.session.update({
      where: { id: auth.sessionId },
      data: { activeOrgId: organizationId, activeWorkspaceId: ws?.id || null },
    });
    return { ok: true, organizationId, workspaceId: ws?.id || null };
  }

  async switchWorkspace(auth: AuthContext, workspaceId: string) {
    const ws = await this.prisma.workspace.findFirst({
      where: { id: workspaceId, organizationId: auth.organizationId, status: 'ACTIVE' },
    });
    if (!ws) throw new ForbiddenException('Workspace not found in active organization');
    await this.prisma.session.update({
      where: { id: auth.sessionId },
      data: { activeWorkspaceId: workspaceId },
    });
    return { ok: true, workspaceId };
  }

  async updateProfile(auth: AuthContext, dto: ProfileUpdateDto) {
    const updated = await this.prisma.user.update({
      where: { id: auth.userId },
      data: dto,
      select: {
        id: true, firstName: true, lastName: true, email: true, phone: true,
        jobTitle: true, bio: true, language: true, timezone: true, dateFormat: true,
        theme: true, twoFactorEnabled: true,
      },
    });
    return updated;
  }

  async changePassword(auth: AuthContext, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: auth.userId } });
    if (!user || !verifyPassword(dto.currentPassword, user.passwordHash)) {
      throw new BadRequestException('Current password is incorrect');
    }
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: auth.userId },
        data: { passwordHash: hashPassword(dto.newPassword) },
      }),
      // A password change invalidates every other session for this account.
      this.prisma.session.updateMany({
        where: { userId: auth.userId, id: { not: auth.sessionId }, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      actorEmail: auth.email,
      action: 'UPDATED',
      entityType: 'Auth',
      summary: 'Changed account password and revoked other sessions',
    });
    return { ok: true };
  }

  async listSessions(auth: AuthContext) {
    const sessions = await this.prisma.session.findMany({
      where: { userId: auth.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, userAgent: true, ipAddress: true, createdAt: true, lastSeenAt: true },
      orderBy: { lastSeenAt: 'desc' },
    });
    return sessions.map((s) => ({ ...s, isCurrent: s.id === auth.sessionId }));
  }

  async revokeOtherSessions(auth: AuthContext) {
    await this.prisma.session.updateMany({
      where: { userId: auth.userId, id: { not: auth.sessionId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly svc: AuthService) {}

  @Public()
  @Throttle({ default: { limit: REGISTER_LIMIT, ttl: AUTH_TTL } })
  @Post('register')
  register(@Body() dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.svc.register(dto, req, res);
  }

  @Public()
  @Throttle({ default: { limit: LOGIN_LIMIT, ttl: AUTH_TTL } })
  @Post('login')
  login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.svc.login(dto, req, res);
  }

  @Get('2fa/status')
  twoFactorStatus(@CurrentAuth() auth: AuthContext) {
    return this.svc.twoFactorStatus(auth);
  }

  @Throttle({ default: { limit: LOGIN_LIMIT, ttl: AUTH_TTL } })
  @Post('2fa/setup')
  twoFactorSetup(@CurrentAuth() auth: AuthContext, @Body() dto: TwoFactorSetupDto) {
    return this.svc.twoFactorSetup(auth, dto);
  }

  @Throttle({ default: { limit: LOGIN_LIMIT, ttl: AUTH_TTL } })
  @Post('2fa/enable')
  twoFactorEnable(@CurrentAuth() auth: AuthContext, @Body() dto: TwoFactorCodeDto) {
    return this.svc.twoFactorEnable(auth, dto);
  }

  @Throttle({ default: { limit: LOGIN_LIMIT, ttl: AUTH_TTL } })
  @Post('2fa/disable')
  twoFactorDisable(@CurrentAuth() auth: AuthContext, @Body() dto: TwoFactorDisableDto) {
    return this.svc.twoFactorDisable(auth, dto);
  }

  @Post('logout')
  logout(@CurrentAuth() auth: AuthContext, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.svc.logout(auth, req, res);
  }

  @Get('me')
  me(@CurrentAuth() auth: AuthContext) {
    return this.svc.me(auth);
  }

  @Public()
  @Throttle({ default: { limit: FORGOT_LIMIT, ttl: AUTH_TTL } })
  @Post('forgot-password')
  forgot(@Body() dto: ForgotDto) {
    return this.svc.forgotPassword(dto);
  }

  @Public()
  @Throttle({ default: { limit: RESET_LIMIT, ttl: AUTH_TTL } })
  @Post('reset-password')
  reset(@Body() dto: ResetDto) {
    return this.svc.resetPassword(dto);
  }

  @Post('onboarding')
  onboarding(@CurrentAuth() auth: AuthContext, @Body() dto: OnboardingDto) {
    return this.svc.completeOnboarding(auth, dto);
  }

  @Post('switch-organization')
  switchOrg(@CurrentAuth() auth: AuthContext, @Body() dto: SwitchOrgDto) {
    return this.svc.switchOrg(auth, dto.organizationId);
  }

  @Post('switch-workspace')
  switchWs(@CurrentAuth() auth: AuthContext, @Body() dto: SwitchWorkspaceDto) {
    return this.svc.switchWorkspace(auth, dto.workspaceId);
  }

  @Patch('profile')
  updateProfile(@CurrentAuth() auth: AuthContext, @Body() dto: ProfileUpdateDto) {
    return this.svc.updateProfile(auth, dto);
  }

  @Post('change-password')
  changePassword(@CurrentAuth() auth: AuthContext, @Body() dto: ChangePasswordDto) {
    return this.svc.changePassword(auth, dto);
  }

  @Get('sessions')
  sessions(@CurrentAuth() auth: AuthContext) {
    return this.svc.listSessions(auth);
  }

  @Delete('sessions/others')
  revokeOthers(@CurrentAuth() auth: AuthContext) {
    return this.svc.revokeOtherSessions(auth);
  }
}

@Module({
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
