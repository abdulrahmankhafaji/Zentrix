import {
  Controller, Get, Post, Patch, Delete, Param, Query, Body, Module, Injectable, NotFoundException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsString, IsOptional, IsNumber, Min, Max, MaxLength, IsIn, IsEmail } from 'class-validator';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { parsePagination } from '../../common/utils/security.util';
import { ciContains } from '../../common/utils/prisma.util';
import { round2, toNum } from '../../common/utils/money.util';
import { TenantRefsService } from '../../common/services/tenant-refs.service';

const COMPANY_STATUSES = ['ACTIVE', 'PENDING', 'INACTIVE', 'ARCHIVED'] as const;

class CompanyDto {
  @IsString() @MaxLength(160) name: string;
  @IsOptional() @IsString() @MaxLength(200) website?: string;
  @IsOptional() @IsString() @MaxLength(80) industry?: string;
  @IsOptional() @IsString() @MaxLength(40) size?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(160) email?: string;
  @IsOptional() @IsString() @MaxLength(200) address?: string;
  @IsOptional() @IsString() @MaxLength(120) location?: string;
  @IsOptional() @IsString() @MaxLength(80) country?: string;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000_000) annualRevenue?: number;
  @IsOptional() @IsIn(COMPANY_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
}

class UpdateCompanyDto {
  @IsOptional() @IsString() @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MaxLength(200) website?: string;
  @IsOptional() @IsString() @MaxLength(80) industry?: string;
  @IsOptional() @IsString() @MaxLength(40) size?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(160) email?: string;
  @IsOptional() @IsString() @MaxLength(200) address?: string;
  @IsOptional() @IsString() @MaxLength(120) location?: string;
  @IsOptional() @IsString() @MaxLength(80) country?: string;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000_000) annualRevenue?: number;
  @IsOptional() @IsIn(COMPANY_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
}

@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly refs: TenantRefsService,
  ) {}

  async list(auth: AuthContext, q: Record<string, string>) {
    const { page, limit, skip } = parsePagination(q);
    const where: any = { organizationId: auth.organizationId, deletedAt: null };
    if (q.industry && q.industry !== 'ALL') where.industry = q.industry;
    if (q.status && q.status !== 'ALL') where.status = q.status;
    if (q.search?.trim()) {
      const s = q.search.trim();
      where.OR = [{ name: ciContains(s) }, { industry: ciContains(s) }, { website: ciContains(s) }];
    }
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const [rows, total, allCount, activeCount, newCount, revAgg] = await Promise.all([
      this.prisma.company.findMany({
        where,
        include: {
          owner: { select: { id: true, firstName: true, lastName: true } },
          _count: { select: { contacts: true, deals: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.company.count({ where }),
      this.prisma.company.count({ where: { organizationId: auth.organizationId, deletedAt: null } }),
      this.prisma.company.count({ where: { organizationId: auth.organizationId, deletedAt: null, status: 'ACTIVE' } }),
      this.prisma.company.count({ where: { organizationId: auth.organizationId, deletedAt: null, createdAt: { gte: startOfMonth } } }),
      this.prisma.company.aggregate({ where: { organizationId: auth.organizationId, deletedAt: null }, _sum: { annualRevenue: true } }),
    ]);
    return {
      data: rows,
      meta: {
        page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)),
        metrics: {
          totalCompanies: allCount,
          activeAccounts: activeCount,
          newCompanies: newCount,
          totalAccountValue: round2(revAgg._sum.annualRevenue),
        },
      },
    };
  }

  async create(auth: AuthContext, dto: CompanyDto) {
    await this.refs.assertRefs(auth.organizationId, [{ kind: 'user', id: dto.ownerId }]);
    const c = await this.prisma.company.create({
      data: {
        ...dto,
        annualRevenue: round2(dto.annualRevenue ?? 0),
        organizationId: auth.organizationId,
        workspaceId: auth.workspaceId,
        ownerId: dto.ownerId || auth.userId,
      },
      include: { owner: { select: { id: true, firstName: true, lastName: true } }, _count: { select: { contacts: true, deals: true } } },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'CREATED', entityType: 'Company', entityId: c.id, summary: `Created company "${c.name}"` });
    return c;
  }

  async update(auth: AuthContext, id: string, dto: UpdateCompanyDto) {
    const existing = await this.prisma.company.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Company not found');
    await this.refs.assertRefs(auth.organizationId, [{ kind: 'user', id: dto.ownerId }]);
    const c = await this.prisma.company.update({
      where: { id },
      data: { ...dto, ...(dto.annualRevenue !== undefined ? { annualRevenue: round2(dto.annualRevenue) } : {}) },
      include: { owner: { select: { id: true, firstName: true, lastName: true } }, _count: { select: { contacts: true, deals: true } } },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'UPDATED', entityType: 'Company', entityId: id, summary: `Updated company "${c.name}"` });
    return c;
  }

  async remove(auth: AuthContext, id: string) {
    const existing = await this.prisma.company.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Company not found');
    const openDeals = await this.prisma.deal.count({
      where: { companyId: id, organizationId: auth.organizationId, status: 'OPEN' },
    });
    // Soft delete keeps contacts, deals and history intact; an open pipeline is
    // surfaced to the caller instead of being silently cascaded away.
    await this.prisma.company.update({ where: { id }, data: { deletedAt: new Date(), status: 'ARCHIVED' } });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'DELETED', entityType: 'Company', entityId: id, summary: `Archived company "${existing.name}" (${openDeals} open deal(s) left untouched)` });
    return { ok: true, openDeals };
  }

  /** Aggregate helper used by analytics; keeps the soft-delete rule in one place. */
  async totalRevenue(auth: AuthContext): Promise<number> {
    const agg = await this.prisma.company.aggregate({
      where: { organizationId: auth.organizationId, deletedAt: null },
      _sum: { annualRevenue: true },
    });
    return toNum(agg._sum.annualRevenue);
  }
}

@ApiTags('Companies')
@Controller('companies')
export class CompaniesController {
  constructor(private readonly svc: CompaniesService) {}
  @Get() @RequirePermissions('companies.view') list(@CurrentAuth() auth: AuthContext, @Query() q: Record<string, string>) { return this.svc.list(auth, q); }
  @Post() @RequirePermissions('companies.create') create(@CurrentAuth() auth: AuthContext, @Body() dto: CompanyDto) { return this.svc.create(auth, dto); }
  @Patch(':id') @RequirePermissions('companies.update') update(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: UpdateCompanyDto) { return this.svc.update(auth, id, dto); }
  @Delete(':id') @RequirePermissions('companies.delete') remove(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.remove(auth, id); }
}

@Module({ controllers: [CompaniesController], providers: [CompaniesService] })
export class CompaniesModule {}
