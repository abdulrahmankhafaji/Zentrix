import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Module,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsString, IsOptional, MinLength, MaxLength, IsIn } from 'class-validator';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { slugify } from '../../common/utils/security.util';
import { TenantRefsService } from '../../common/services/tenant-refs.service';
import { PlanLimitsService } from '../../common/services/plan-limits.service';

class CreateWorkspaceDto {
  @IsString() @MinLength(2) @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(60) slug?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsString() @MaxLength(8) currency?: string;
  @IsOptional() @IsString() @MaxLength(60) timezone?: string;
  @IsOptional() @IsIn(['ORG_WIDE', 'PRIVATE']) visibility?: string;
}

class UpdateWorkspaceDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(60) slug?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsString() @MaxLength(80) defaultRole?: string;
  @IsOptional() @IsIn(['ADMINS_ONLY', 'ALL_MEMBERS']) invitePolicy?: string;
  @IsOptional() @IsString() defaultPipelineId?: string;
  @IsOptional() @IsString() @MaxLength(8) currency?: string;
  @IsOptional() @IsString() @MaxLength(20) dateFormat?: string;
  @IsOptional() @IsString() @MaxLength(60) timezone?: string;
  @IsOptional() @IsIn(['ORG_WIDE', 'PRIVATE']) visibility?: string;
  @IsOptional() @IsIn(['ACTIVE', 'ARCHIVED']) status?: string;
}

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly refs: TenantRefsService,
    private readonly planLimits: PlanLimitsService,
  ) {}

  list(auth: AuthContext) {
    return this.prisma.workspace.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async create(auth: AuthContext, dto: CreateWorkspaceDto) {
    await this.planLimits.assertCanAddWorkspaces(auth.organizationId, 1);
    const ws = await this.prisma.workspace.create({
      data: {
        organizationId: auth.organizationId,
        name: dto.name.trim(),
        slug: slugify(dto.slug || dto.name),
        description: dto.description,
        currency: dto.currency || 'USD',
        timezone: dto.timezone || 'UTC',
        visibility: dto.visibility || 'ORG_WIDE',
      },
    });
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'CREATED',
      entityType: 'Workspace',
      entityId: ws.id,
      summary: `Created workspace "${ws.name}"`,
    });
    return ws;
  }

  async update(auth: AuthContext, id: string, dto: UpdateWorkspaceDto) {
    const existing = await this.prisma.workspace.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!existing) throw new NotFoundException('Workspace not found');
    // A default pipeline is a cross-record reference: it must belong to us.
    if (dto.defaultPipelineId) {
      await this.refs.assertPipeline(auth.organizationId, dto.defaultPipelineId);
    }
    const ws = await this.prisma.workspace.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.slug ? { slug: slugify(dto.slug) } : {}),
      },
    });
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'UPDATED',
      entityType: 'Workspace',
      entityId: ws.id,
      summary: `Updated workspace settings for "${ws.name}"`,
    });
    return ws;
  }
}

@ApiTags('Workspaces')
@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly svc: WorkspacesService) {}

  @Get()
  @RequirePermissions('workspace.view')
  list(@CurrentAuth() auth: AuthContext) {
    return this.svc.list(auth);
  }

  @Post()
  @RequirePermissions('workspace.manage')
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateWorkspaceDto) {
    return this.svc.create(auth, dto);
  }

  @Patch(':id')
  @RequirePermissions('workspace.manage')
  update(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: UpdateWorkspaceDto) {
    return this.svc.update(auth, id, dto);
  }
}

@Module({
  controllers: [WorkspacesController],
  providers: [WorkspacesService],
})
export class WorkspacesModule {}
