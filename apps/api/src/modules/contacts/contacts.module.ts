import {
  Controller, Get, Post, Patch, Delete, Param, Query, Body, Res, Module, Injectable,
  NotFoundException, ConflictException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsString, IsOptional, MaxLength, IsIn, IsEmail } from 'class-validator';
import { Response } from 'express';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { parsePagination, toCsv } from '../../common/utils/security.util';
import { ciContains, normalizeEmail } from '../../common/utils/prisma.util';
import { TenantRefsService } from '../../common/services/tenant-refs.service';

const CONTACT_TYPES = ['CUSTOMER', 'LEAD', 'OPPORTUNITY', 'PARTNER'] as const;
const CONTACT_STATUSES = ['ACTIVE', 'INACTIVE'] as const;

class ContactDto {
  @IsString() @MaxLength(80) firstName: string;
  @IsString() @MaxLength(80) lastName: string;
  @IsOptional() @IsEmail() @MaxLength(160) email?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(80) jobTitle?: string;
  @IsOptional() @IsString() companyId?: string;
  @IsOptional() @IsIn(CONTACT_TYPES as unknown as string[]) contactType?: string;
  @IsOptional() @IsIn(CONTACT_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsString() @MaxLength(4000) notes?: string;
}

class UpdateContactDto {
  @IsOptional() @IsString() @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MaxLength(80) lastName?: string;
  @IsOptional() @IsEmail() @MaxLength(160) email?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(80) jobTitle?: string;
  @IsOptional() @IsString() companyId?: string;
  @IsOptional() @IsIn(CONTACT_TYPES as unknown as string[]) contactType?: string;
  @IsOptional() @IsIn(CONTACT_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsString() @MaxLength(4000) notes?: string;
}

@Injectable()
export class ContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly refs: TenantRefsService,
  ) {}

  async list(auth: AuthContext, q: Record<string, string>) {
    const { page, limit, skip } = parsePagination(q);
    const where: any = { organizationId: auth.organizationId, deletedAt: null };
    if (q.contactType && q.contactType !== 'ALL') where.contactType = q.contactType;
    if (q.status && q.status !== 'ALL') where.status = q.status;
    if (q.search?.trim()) {
      const s = q.search.trim();
      where.OR = [
        { firstName: ciContains(s) },
        { lastName: ciContains(s) },
        { email: ciContains(s) },
        { jobTitle: ciContains(s) },
      ];
    }
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const [rows, total, allContacts, activeContacts, newMonth, companiesCount] = await Promise.all([
      this.prisma.contact.findMany({
        where,
        include: {
          company: { select: { id: true, name: true } },
          owner: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.contact.count({ where }),
      this.prisma.contact.count({ where: { organizationId: auth.organizationId, deletedAt: null } }),
      this.prisma.contact.count({ where: { organizationId: auth.organizationId, deletedAt: null, status: 'ACTIVE' } }),
      this.prisma.contact.count({ where: { organizationId: auth.organizationId, deletedAt: null, createdAt: { gte: startOfMonth } } }),
      this.prisma.company.count({ where: { organizationId: auth.organizationId, deletedAt: null } }),
    ]);
    return {
      data: rows,
      meta: {
        page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)),
        metrics: { totalContacts: allContacts, activeContacts, newThisMonth: newMonth, companies: companiesCount },
      },
    };
  }

  private async assertNoDuplicateEmail(organizationId: string, email: string | undefined | null, excludeId?: string) {
    const normalized = normalizeEmail(email || '');
    if (!normalized) return;
    const dup = await this.prisma.contact.findFirst({
      where: {
        organizationId,
        deletedAt: null,
        email: normalized,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (dup) throw new ConflictException('An active contact with this email already exists in this organization');
  }

  async create(auth: AuthContext, dto: ContactDto) {
    await this.refs.assertRefs(auth.organizationId, [
      { kind: 'company', id: dto.companyId },
      { kind: 'user', id: dto.ownerId },
    ]);
    await this.assertNoDuplicateEmail(auth.organizationId, dto.email);
    const contact = await this.prisma.contact.create({
      data: {
        ...dto,
        email: dto.email ? normalizeEmail(dto.email) : dto.email,
        organizationId: auth.organizationId,
        workspaceId: auth.workspaceId,
        ownerId: dto.ownerId || auth.userId,
        lastActivityAt: new Date(),
      },
      include: { company: { select: { id: true, name: true } }, owner: { select: { id: true, firstName: true, lastName: true } } },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'CREATED', entityType: 'Contact', entityId: contact.id, summary: `Created contact "${contact.firstName} ${contact.lastName}"` });
    return contact;
  }

  async update(auth: AuthContext, id: string, dto: UpdateContactDto) {
    const existing = await this.prisma.contact.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Contact not found');
    await this.refs.assertRefs(auth.organizationId, [
      { kind: 'company', id: dto.companyId },
      { kind: 'user', id: dto.ownerId },
    ]);
    if (dto.email && normalizeEmail(dto.email) !== normalizeEmail(existing.email || '')) {
      await this.assertNoDuplicateEmail(auth.organizationId, dto.email, id);
    }
    const contact = await this.prisma.contact.update({
      where: { id },
      data: { ...dto, email: dto.email ? normalizeEmail(dto.email) : dto.email },
      include: { company: { select: { id: true, name: true } }, owner: { select: { id: true, firstName: true, lastName: true } } },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'UPDATED', entityType: 'Contact', entityId: id, summary: `Updated contact "${contact.firstName} ${contact.lastName}"` });
    return contact;
  }

  async remove(auth: AuthContext, id: string) {
    const existing = await this.prisma.contact.findFirst({ where: { id, organizationId: auth.organizationId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Contact not found');
    // Soft delete: deals and activity history keep pointing at the contact, so
    // removing a person never silently rewrites closed business records.
    await this.prisma.contact.update({ where: { id }, data: { deletedAt: new Date(), status: 'INACTIVE' } });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'DELETED', entityType: 'Contact', entityId: id, summary: `Deleted contact "${existing.firstName} ${existing.lastName}"` });
    return { ok: true };
  }

  async exportCsv(auth: AuthContext, res: Response) {
    const rows = await this.prisma.contact.findMany({
      where: { organizationId: auth.organizationId, deletedAt: null },
      include: { company: true, owner: true },
      take: 5000,
    });
    const csv = toCsv(
      ['First Name', 'Last Name', 'Email', 'Phone', 'Company', 'Job Title', 'Type', 'Owner'],
      rows.map((r) => [r.firstName, r.lastName, r.email || '', r.phone || '', r.company?.name || '', r.jobTitle || '', r.contactType, r.owner ? `${r.owner.firstName} ${r.owner.lastName}` : '']),
    );
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'EXPORTED', entityType: 'Contact', summary: `Exported ${rows.length} contacts as CSV` });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="zentrix-contacts.csv"');
    res.send(csv);
  }
}

@ApiTags('Contacts')
@Controller('contacts')
export class ContactsController {
  constructor(private readonly svc: ContactsService) {}
  @Get() @RequirePermissions('contacts.view') list(@CurrentAuth() auth: AuthContext, @Query() q: Record<string, string>) { return this.svc.list(auth, q); }
  @Get('export') @RequirePermissions('contacts.export') export(@CurrentAuth() auth: AuthContext, @Res() res: Response) { return this.svc.exportCsv(auth, res); }
  @Post() @RequirePermissions('contacts.create') create(@CurrentAuth() auth: AuthContext, @Body() dto: ContactDto) { return this.svc.create(auth, dto); }
  @Patch(':id') @RequirePermissions('contacts.update') update(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: UpdateContactDto) { return this.svc.update(auth, id, dto); }
  @Delete(':id') @RequirePermissions('contacts.delete') remove(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.remove(auth, id); }
}

@Module({ controllers: [ContactsController], providers: [ContactsService] })
export class ContactsModule {}
