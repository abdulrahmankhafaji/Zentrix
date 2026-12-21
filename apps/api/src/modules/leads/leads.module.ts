import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  Res,
  Module,
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  IsString, IsOptional, IsNumber, IsArray, IsBoolean, Min, Max, MaxLength, IsIn, IsEmail,
} from 'class-validator';
import { Response } from 'express';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { NotificationsService } from '../notifications/notifications.module';
import { CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { parsePagination, toCsv } from '../../common/utils/security.util';
import { ciContains, normalizeEmail } from '../../common/utils/prisma.util';
import { round2 } from '../../common/utils/money.util';
import { TenantRefsService } from '../../common/services/tenant-refs.service';
import { PlanLimitsService } from '../../common/services/plan-limits.service';

const LEAD_STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'CONVERTED', 'LOST'] as const;
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;

class LeadDto {
  @IsString() @MaxLength(80) firstName: string;
  @IsString() @MaxLength(80) lastName: string;
  @IsOptional() @IsEmail() @MaxLength(160) email?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(120) companyName?: string;
  @IsOptional() @IsString() companyId?: string;
  @IsOptional() @IsString() @MaxLength(80) jobTitle?: string;
  @IsOptional() @IsString() @MaxLength(60) source?: string;
  @IsOptional() @IsIn(LEAD_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsIn(PRIORITIES as unknown as string[]) priority?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(100) score?: number;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) estimatedValue?: number;
  @IsOptional() @IsString() @MaxLength(4000) notes?: string;
}

class UpdateLeadDto {
  @IsOptional() @IsString() @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MaxLength(80) lastName?: string;
  @IsOptional() @IsEmail() @MaxLength(160) email?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(120) companyName?: string;
  @IsOptional() @IsString() companyId?: string;
  @IsOptional() @IsString() @MaxLength(80) jobTitle?: string;
  @IsOptional() @IsString() @MaxLength(60) source?: string;
  @IsOptional() @IsIn(LEAD_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsIn(PRIORITIES as unknown as string[]) priority?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(100) score?: number;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) estimatedValue?: number;
  @IsOptional() @IsString() @MaxLength(4000) notes?: string;
}

class BulkAssignDto {
  @IsArray() @IsString({ each: true }) ids: string[];
  @IsString() ownerId: string;
}

class BulkDeleteDto {
  @IsArray() @IsString({ each: true }) ids: string[];
}

class ConvertLeadDto {
  @IsOptional() @IsBoolean() createNewCompany?: boolean;
  @IsOptional() @IsString() @MaxLength(120) companyName?: string;
  @IsOptional() @IsBoolean() createDeal?: boolean;
  @IsOptional() @IsString() @MaxLength(160) dealName?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) dealValue?: number;
}

const LEAD_SORT_ALLOWLIST = new Set(['createdAt', 'firstName', 'lastName', 'status', 'priority', 'estimatedValue', 'score']);

@Injectable()
export class LeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly refs: TenantRefsService,
    private readonly planLimits: PlanLimitsService,
  ) {}

  async list(auth: AuthContext, q: Record<string, string>) {
    const { page, limit, skip } = parsePagination(q);
    const where: any = { organizationId: auth.organizationId, deletedAt: null };
    if (q.status && q.status !== 'ALL') where.status = q.status;
    if (q.source && q.source !== 'ALL') where.source = q.source;
    if (q.priority && q.priority !== 'ALL') where.priority = q.priority;
    if (q.ownerId && q.ownerId !== 'ALL') where.ownerId = q.ownerId;
    if (q.search?.trim()) {
      const s = q.search.trim();
      where.OR = [
        { firstName: ciContains(s) },
        { lastName: ciContains(s) },
        { email: ciContains(s) },
        { companyName: ciContains(s) },
      ];
    }
    const sortBy = LEAD_SORT_ALLOWLIST.has(q.sortBy) ? q.sortBy : 'createdAt';
    const sortDir = q.sortDir === 'asc' ? 'asc' : 'desc';

    const [rows, total, allCount, newCount, qualifiedCount, convertedCount] = await Promise.all([
      this.prisma.lead.findMany({
        where,
        include: {
          owner: { select: { id: true, firstName: true, lastName: true, email: true } },
          company: { select: { id: true, name: true } },
        },
        orderBy: { [sortBy]: sortDir },
        skip,
        take: limit,
      }),
      this.prisma.lead.count({ where }),
      this.prisma.lead.count({ where: { organizationId: auth.organizationId, deletedAt: null } }),
      this.prisma.lead.count({ where: { organizationId: auth.organizationId, deletedAt: null, status: 'NEW' } }),
      this.prisma.lead.count({ where: { organizationId: auth.organizationId, deletedAt: null, status: 'QUALIFIED' } }),
      this.prisma.lead.count({ where: { organizationId: auth.organizationId, deletedAt: null, status: 'CONVERTED' } }),
    ]);

    return {
      data: rows,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        metrics: {
          totalLeads: allCount,
          newLeads: newCount,
          qualifiedLeads: qualifiedCount,
          conversionRate: allCount > 0 ? Number((((qualifiedCount + convertedCount) / allCount) * 100).toFixed(1)) : 0,
        },
      },
    };
  }

  async getOne(auth: AuthContext, id: string) {
    const lead = await this.prisma.lead.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
      include: {
        owner: { select: { id: true, firstName: true, lastName: true, email: true, jobTitle: true } },
        company: true,
        tasks: { orderBy: { dueAt: 'asc' }, include: { assignee: { select: { id: true, firstName: true, lastName: true } } } },
        deals: { include: { stage: true } },
      },
    });
    if (!lead) throw new NotFoundException('Lead not found');
    const activities = await this.prisma.activityLog.findMany({
      where: { organizationId: auth.organizationId, entityType: 'Lead', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });
    return { ...lead, activities };
  }

  /** Duplicate rule: one active lead per email address inside an organization. */
  private async assertNoDuplicateEmail(organizationId: string, email: string | undefined | null, excludeId?: string) {
    const normalized = normalizeEmail(email || '');
    if (!normalized) return;
    const dup = await this.prisma.lead.findFirst({
      where: {
        organizationId,
        deletedAt: null,
        email: normalized,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (dup) {
      throw new ConflictException('An active lead with this email already exists in this organization');
    }
  }

  async create(auth: AuthContext, dto: LeadDto) {
    const ownerId = dto.ownerId || auth.userId;
    await this.refs.assertRefs(auth.organizationId, [
      { kind: 'user', id: dto.ownerId },
      { kind: 'company', id: dto.companyId },
    ]);
    await this.planLimits.assertCanAddLeads(auth.organizationId, 1);
    await this.assertNoDuplicateEmail(auth.organizationId, dto.email);

    const lead = await this.prisma.lead.create({
      data: {
        ...dto,
        email: dto.email ? normalizeEmail(dto.email) : dto.email,
        estimatedValue: round2(dto.estimatedValue ?? 0),
        organizationId: auth.organizationId,
        workspaceId: auth.workspaceId,
        ownerId,
      },
      include: { owner: { select: { id: true, firstName: true, lastName: true } } },
    });
    await this.audit.log({
      organizationId: auth.organizationId,
      workspaceId: auth.workspaceId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      actorEmail: auth.email,
      action: 'CREATED',
      entityType: 'Lead',
      entityId: lead.id,
      summary: `Created lead "${lead.firstName} ${lead.lastName}"`,
    });
    if (ownerId && ownerId !== auth.userId) {
      await this.notifications.createNotification({
        organizationId: auth.organizationId,
        recipientUserId: ownerId,
        category: 'DEALS',
        title: `${auth.firstName} ${auth.lastName} assigned you a new lead`,
        body: `${lead.firstName} ${lead.lastName} • ${lead.companyName || 'Direct'}`,
        entityType: 'Lead',
        entityId: lead.id,
        actionLabel: 'View Lead',
        actionHref: `/leads/${lead.id}`,
      });
    }
    return lead;
  }

  async update(auth: AuthContext, id: string, dto: UpdateLeadDto) {
    const existing = await this.prisma.lead.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Lead not found');
    await this.refs.assertRefs(auth.organizationId, [
      { kind: 'user', id: dto.ownerId },
      { kind: 'company', id: dto.companyId },
    ]);
    if (dto.email && normalizeEmail(dto.email) !== normalizeEmail(existing.email || '')) {
      await this.assertNoDuplicateEmail(auth.organizationId, dto.email, id);
    }
    const lead = await this.prisma.lead.update({
      where: { id },
      data: {
        ...dto,
        email: dto.email ? normalizeEmail(dto.email) : dto.email,
        ...(dto.estimatedValue !== undefined ? { estimatedValue: round2(dto.estimatedValue) } : {}),
      },
      include: { owner: { select: { id: true, firstName: true, lastName: true } } },
    });
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      actorEmail: auth.email,
      action: 'UPDATED',
      entityType: 'Lead',
      entityId: id,
      summary: `Updated lead "${lead.firstName} ${lead.lastName}" (${lead.status})`,
    });
    return lead;
  }

  async remove(auth: AuthContext, id: string) {
    const existing = await this.prisma.lead.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Lead not found');
    await this.prisma.lead.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'DELETED',
      entityType: 'Lead',
      entityId: id,
      summary: `Deleted lead "${existing.firstName} ${existing.lastName}"`,
    });
    return { ok: true };
  }

  async bulkAssign(auth: AuthContext, dto: BulkAssignDto) {
    await this.refs.assertUserIsMember(auth.organizationId, dto.ownerId);
    const result = await this.prisma.lead.updateMany({
      where: { id: { in: dto.ids }, organizationId: auth.organizationId, deletedAt: null },
      data: { ownerId: dto.ownerId },
    });
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'UPDATED',
      entityType: 'Lead',
      summary: `Bulk assigned ${result.count} lead(s) to a team member`,
    });
    return { updated: result.count };
  }

  async bulkDelete(auth: AuthContext, dto: BulkDeleteDto) {
    const result = await this.prisma.lead.updateMany({
      where: { id: { in: dto.ids }, organizationId: auth.organizationId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'DELETED',
      entityType: 'Lead',
      summary: `Bulk deleted ${result.count} lead(s)`,
    });
    return { deleted: result.count };
  }

  async convert(auth: AuthContext, id: string, dto: ConvertLeadDto) {
    const lead = await this.prisma.lead.findFirst({
      where: { id, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!lead) throw new NotFoundException('Lead not found');
    if (lead.convertedAt || lead.convertedContactId) {
      throw new ConflictException('Lead has already been converted');
    }
    // A lead that points at a company must point at one of ours.
    await this.refs.assertRefs(auth.organizationId, [{ kind: 'company', id: lead.companyId }]);

    const res = await this.prisma.$transaction(async (tx) => {
      let companyId = lead.companyId;
      if (!companyId && (dto.createNewCompany || lead.companyName)) {
        const cName = dto.companyName || lead.companyName || `${lead.firstName} ${lead.lastName} Co`;
        const comp = await tx.company.create({
          data: {
            organizationId: auth.organizationId,
            workspaceId: auth.workspaceId,
            name: cName,
            ownerId: lead.ownerId || auth.userId,
            status: 'ACTIVE',
          },
        });
        companyId = comp.id;
      }

      const contact = await tx.contact.create({
        data: {
          organizationId: auth.organizationId,
          workspaceId: auth.workspaceId,
          firstName: lead.firstName,
          lastName: lead.lastName,
          email: lead.email,
          phone: lead.phone,
          jobTitle: lead.jobTitle,
          companyId,
          contactType: 'CUSTOMER',
          ownerId: lead.ownerId || auth.userId,
          notes: lead.notes,
          lastActivityAt: new Date(),
        },
      });

      let dealId: string | null = null;
      if (dto.createDeal) {
        const pipeline = await tx.pipeline.findFirst({
          where: { organizationId: auth.organizationId, isDefault: true },
          include: { stages: { orderBy: { sortOrder: 'asc' } } },
        });
        if (pipeline && pipeline.stages.length > 0) {
          const deal = await tx.deal.create({
            data: {
              organizationId: auth.organizationId,
              workspaceId: auth.workspaceId,
              pipelineId: pipeline.id,
              stageId: pipeline.stages[0].id,
              companyId,
              primaryContactId: contact.id,
              leadId: lead.id,
              name: dto.dealName || `${lead.companyName || lead.firstName} Opportunity`,
              value: round2(dto.dealValue ?? lead.estimatedValue ?? 0),
              probability: pipeline.stages[0].probability,
              ownerId: lead.ownerId || auth.userId,
              priority: lead.priority,
              status: 'OPEN',
            },
          });
          dealId = deal.id;
        }
      }

      const updatedLead = await tx.lead.update({
        where: { id: lead.id },
        data: {
          status: 'CONVERTED',
          convertedAt: new Date(),
          convertedContactId: contact.id,
          convertedDealId: dealId,
          companyId,
        },
      });

      return { lead: updatedLead, contact, dealId, companyId };
    });

    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'CONVERTED',
      entityType: 'Lead',
      entityId: id,
      summary: `Converted lead "${lead.firstName} ${lead.lastName}" to contact${res.dealId ? ' & deal' : ''}`,
    });
    return res;
  }

  async exportCsv(auth: AuthContext, res: Response) {
    const rows = await this.prisma.lead.findMany({
      where: { organizationId: auth.organizationId, deletedAt: null },
      include: { owner: { select: { firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    const csv = toCsv(
      ['First Name', 'Last Name', 'Company', 'Email', 'Phone', 'Source', 'Status', 'Priority', 'Score', 'Estimated Value', 'Owner'],
      rows.map((r) => [
        r.firstName, r.lastName, r.companyName || '', r.email || '', r.phone || '',
        r.source, r.status, r.priority, r.score, r.estimatedValue,
        r.owner ? `${r.owner.firstName} ${r.owner.lastName}` : '',
      ]),
    );
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'EXPORTED',
      entityType: 'Lead',
      summary: `Exported ${rows.length} leads as CSV`,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="zentrix-leads.csv"');
    res.send(csv);
  }
}

@ApiTags('Leads')
@Controller('leads')
export class LeadsController {
  constructor(private readonly svc: LeadsService) {}

  @Get()
  @RequirePermissions('leads.view')
  list(@CurrentAuth() auth: AuthContext, @Query() q: Record<string, string>) {
    return this.svc.list(auth, q);
  }

  @Get('export')
  @RequirePermissions('leads.export')
  export(@CurrentAuth() auth: AuthContext, @Res() res: Response) {
    return this.svc.exportCsv(auth, res);
  }

  @Get(':id')
  @RequirePermissions('leads.view')
  getOne(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.svc.getOne(auth, id);
  }

  @Post()
  @RequirePermissions('leads.create')
  create(@CurrentAuth() auth: AuthContext, @Body() dto: LeadDto) {
    return this.svc.create(auth, dto);
  }

  @Post('bulk-assign')
  @RequirePermissions('leads.assign')
  bulkAssign(@CurrentAuth() auth: AuthContext, @Body() dto: BulkAssignDto) {
    return this.svc.bulkAssign(auth, dto);
  }

  @Post('bulk-delete')
  @RequirePermissions('leads.delete')
  bulkDelete(@CurrentAuth() auth: AuthContext, @Body() dto: BulkDeleteDto) {
    return this.svc.bulkDelete(auth, dto);
  }

  @Patch(':id')
  @RequirePermissions('leads.update')
  update(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: UpdateLeadDto) {
    return this.svc.update(auth, id, dto);
  }

  @Post(':id/convert')
  @RequirePermissions('leads.update', 'contacts.create')
  convert(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: ConvertLeadDto) {
    return this.svc.convert(auth, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('leads.delete')
  remove(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.svc.remove(auth, id);
  }
}

@Module({ controllers: [LeadsController], providers: [LeadsService] })
export class LeadsModule {}
