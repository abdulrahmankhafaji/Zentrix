import {
  Controller,
  Get,
  Patch,
  Delete,
  Body,
  Module,
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, IsBoolean, IsInt, Min, Max, MaxLength, Matches } from 'class-validator';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';

class UpdateOrgDto {
  @IsOptional() @IsString() @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MaxLength(60) @Matches(/^[a-z0-9-]+$/, { message: 'slug may only contain lowercase letters, numbers and dashes' }) slug?: string;
  @IsOptional() @IsString() @MaxLength(80) industry?: string;
  @IsOptional() @IsString() @MaxLength(200) website?: string;
  @IsOptional() @IsString() @MaxLength(160) companyEmail?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(40) companySize?: string;
  @IsOptional() @IsString() @MaxLength(80) country?: string;
  @IsOptional() @IsString() @MaxLength(60) timezone?: string;
  @IsOptional() @IsString() @MaxLength(20) dateFormat?: string;
  @IsOptional() @IsString() @MaxLength(8) defaultCurrency?: string;
  @IsOptional() @IsString() @MaxLength(20) brandColor?: string;
  @IsOptional() @IsBoolean() require2FA?: boolean;
  @IsOptional() @IsInt() @Min(15) @Max(43200) sessionTimeoutMin?: number;
  @IsOptional() @IsString() @MaxLength(500) allowedDomains?: string;
}

class DeleteOrgDto {
  @IsString() confirmName: string;
}

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getCurrent(auth: AuthContext) {
    const org = await this.prisma.organization.findUnique({
      where: { id: auth.organizationId },
      include: { _count: { select: { memberships: true, workspaces: true, leads: true } } },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return org;
  }

  async updateCurrent(auth: AuthContext, dto: UpdateOrgDto) {
    if (dto.slug) {
      const taken = await this.prisma.organization.findFirst({
        where: { slug: dto.slug, id: { not: auth.organizationId } },
        select: { id: true },
      });
      if (taken) throw new BadRequestException('That organization slug is already in use');
    }
    const org = await this.prisma.organization.update({
      where: { id: auth.organizationId },
      data: dto,
    });
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'UPDATED',
      entityType: 'Organization',
      entityId: org.id,
      summary: 'Updated organization settings',
    });
    return org;
  }

  async archiveCurrent(auth: AuthContext, dto: DeleteOrgDto) {
    const org = await this.prisma.organization.findUnique({ where: { id: auth.organizationId } });
    if (!org) throw new NotFoundException('Organization not found');
    if (dto.confirmName.trim() !== org.name.trim()) {
      throw new BadRequestException('Confirmation name does not match organization name');
    }
    await this.prisma.organization.update({ where: { id: org.id }, data: { status: 'ARCHIVED' } });
    await this.audit.log({
      organizationId: org.id,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'DELETED',
      entityType: 'Organization',
      entityId: org.id,
      summary: `Archived organization "${org.name}"`,
    });
    return { ok: true, status: 'ARCHIVED' };
  }
}

@ApiTags('Organizations')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly svc: OrganizationsService) {}

  @Get('current')
  @RequirePermissions('organization.settings.view')
  getCurrent(@CurrentAuth() auth: AuthContext) {
    return this.svc.getCurrent(auth);
  }

  @Patch('current')
  @RequirePermissions('organization.settings.update')
  updateCurrent(@CurrentAuth() auth: AuthContext, @Body() dto: UpdateOrgDto) {
    return this.svc.updateCurrent(auth, dto);
  }

  @Delete('current')
  @RequirePermissions('organization.settings.delete')
  archiveCurrent(@CurrentAuth() auth: AuthContext, @Body() dto: DeleteOrgDto) {
    return this.svc.archiveCurrent(auth, dto);
  }
}

@Module({
  controllers: [OrganizationsController],
  providers: [OrganizationsService],
})
export class OrganizationsModule {}
