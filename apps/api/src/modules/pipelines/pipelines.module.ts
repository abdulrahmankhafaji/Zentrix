import {
  Controller, Get, Post, Patch, Delete, Param, Query, Body, Res, Module, Injectable, NotFoundException, BadRequestException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsString, IsOptional, IsNumber, Min, Max, MaxLength, IsIn, IsDateString } from 'class-validator';
import { Response } from 'express';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { Optional } from '@nestjs/common';
import { NotificationsGateway } from '../notifications/notifications.gateway';
import { CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { toCsv } from '../../common/utils/security.util';
import { ciContains } from '../../common/utils/prisma.util';
import { round2, toNum, sumMoney } from '../../common/utils/money.util';
import { TenantRefsService } from '../../common/services/tenant-refs.service';
import { FilesModule, FilesService } from '../files/files.module';

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;
const DEAL_STATUSES = ['OPEN', 'WON', 'LOST'] as const;

class DealDto {
  @IsString() @MaxLength(160) name: string;
  @IsOptional() @IsString() pipelineId?: string;
  @IsOptional() @IsString() stageId?: string;
  @IsOptional() @IsString() companyId?: string;
  @IsOptional() @IsString() primaryContactId?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) value?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) probability?: number;
  @IsOptional() @IsDateString() expectedCloseDate?: string;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsIn(PRIORITIES as unknown as string[]) priority?: string;
  @IsOptional() @IsString() @MaxLength(300) tags?: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
}

class UpdateDealDto {
  @IsOptional() @IsString() @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000_000) value?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) probability?: number;
  @IsOptional() @IsDateString() expectedCloseDate?: string;
  @IsOptional() @IsIn(PRIORITIES as unknown as string[]) priority?: string;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsString() companyId?: string;
  @IsOptional() @IsString() primaryContactId?: string;
  @IsOptional() @IsString() @MaxLength(300) tags?: string;
}

class MoveStageDto {
  @IsString() stageId: string;
  @IsOptional() @IsNumber() @Min(0) sortOrder?: number;
}

class LostDto {
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

class DealNoteDto {
  @IsString() @MaxLength(4000) content: string;
}

@Injectable()
export class PipelinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly refs: TenantRefsService,
    private readonly files: FilesService,
    // Absent on serverless hosts, where a persistent socket cannot be held.
    @Optional() private readonly gateway?: NotificationsGateway,
  ) {}

  async listPipelines(auth: AuthContext) {
    return this.prisma.pipeline.findMany({
      where: { organizationId: auth.organizationId },
      include: { stages: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async listDeals(auth: AuthContext, q: Record<string, string>) {
    const pipeline = q.pipelineId
      ? await this.prisma.pipeline.findFirst({ where: { id: q.pipelineId, organizationId: auth.organizationId }, include: { stages: { orderBy: { sortOrder: 'asc' } } } })
      : await this.prisma.pipeline.findFirst({ where: { organizationId: auth.organizationId, isDefault: true }, include: { stages: { orderBy: { sortOrder: 'asc' } } } });

    const where: any = { organizationId: auth.organizationId };
    if (pipeline) where.pipelineId = pipeline.id;
    if (q.priority && q.priority !== 'ALL') where.priority = q.priority;
    if (q.status && q.status !== 'ALL') where.status = q.status;
    if (q.search?.trim()) {
      const s = q.search.trim();
      where.OR = [{ name: ciContains(s) }, { tags: ciContains(s) }];
    }

    // Bounded read: a Kanban board never needs an unbounded result set, and the
    // cap keeps a large tenant from pulling the whole pipeline into one response.
    const take = Math.min(1000, Math.max(1, Number(q.limit) || 500));
    const deals = await this.prisma.deal.findMany({
      where,
      include: {
        stage: true,
        company: { select: { id: true, name: true } },
        owner: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: [{ sortOrder: 'asc' }, { updatedAt: 'desc' }],
      take,
    });

    const totalValue = sumMoney(deals.filter((d) => d.status !== 'LOST').map((d) => d.value));
    const activeDeals = deals.filter((d) => d.status === 'OPEN').length;
    const wonDeals = deals.filter((d) => d.status === 'WON').length;
    const avgValue = deals.length > 0 ? round2(totalValue / deals.length) : 0;

    return {
      pipeline,
      data: deals,
      metrics: { totalPipelineValue: totalValue, activeDeals, wonDeals, averageDealValue: avgValue },
    };
  }

  async getDeal(auth: AuthContext, id: string) {
    const deal = await this.prisma.deal.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        pipeline: { include: { stages: { orderBy: { sortOrder: 'asc' } } } },
        stage: true,
        company: { include: { contacts: { where: { deletedAt: null }, take: 5 } } },
        primaryContact: true,
        owner: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, jobTitle: true } },
        tasks: { orderBy: { dueAt: 'asc' } },
        notes: { orderBy: { createdAt: 'desc' } },
        attachments: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!deal) throw new NotFoundException('Deal not found');
    const activities = await this.prisma.activityLog.findMany({
      where: { organizationId: auth.organizationId, entityType: 'Deal', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return { ...deal, activities };
  }

  private async assertDealRefs(auth: AuthContext, dto: { companyId?: string; primaryContactId?: string; ownerId?: string }) {
    await this.refs.assertRefs(auth.organizationId, [
      { kind: 'company', id: dto.companyId },
      { kind: 'contact', id: dto.primaryContactId },
      { kind: 'user', id: dto.ownerId },
    ]);
    // Both sides of the relation must belong to the same tenant AND be consistent
    // with each other: a contact cannot be the primary contact of a deal whose
    // company is a different company.
    if (dto.companyId && dto.primaryContactId) {
      const contact = await this.prisma.contact.findFirst({
        where: { id: dto.primaryContactId, organizationId: auth.organizationId },
        select: { companyId: true },
      });
      if (contact?.companyId && contact.companyId !== dto.companyId) {
        throw new BadRequestException('The selected contact belongs to a different company');
      }
    }
  }

  async createDeal(auth: AuthContext, dto: DealDto) {
    const pipeline = dto.pipelineId
      ? await this.prisma.pipeline.findFirst({ where: { id: dto.pipelineId, organizationId: auth.organizationId }, include: { stages: { orderBy: { sortOrder: 'asc' } } } })
      : await this.prisma.pipeline.findFirst({ where: { organizationId: auth.organizationId, isDefault: true }, include: { stages: { orderBy: { sortOrder: 'asc' } } } });
    if (!pipeline) throw new NotFoundException('Pipeline not found');
    const stage = (dto.stageId ? pipeline.stages.find((s) => s.id === dto.stageId) : pipeline.stages[0]) || pipeline.stages[0];
    if (!stage) throw new BadRequestException('The pipeline has no stages configured');
    await this.assertDealRefs(auth, dto);

    const deal = await this.prisma.deal.create({
      data: {
        organizationId: auth.organizationId,
        workspaceId: auth.workspaceId,
        pipelineId: pipeline.id,
        stageId: stage.id,
        companyId: dto.companyId || null,
        primaryContactId: dto.primaryContactId || null,
        name: dto.name,
        description: dto.description,
        value: round2(dto.value ?? 0),
        probability: dto.probability ?? stage.probability,
        expectedCloseDate: dto.expectedCloseDate ? new Date(dto.expectedCloseDate) : null,
        ownerId: dto.ownerId || auth.userId,
        priority: dto.priority || 'MEDIUM',
        tags: dto.tags,
        status: stage.category === 'WON' ? 'WON' : stage.category === 'LOST' ? 'LOST' : 'OPEN',
      },
      include: { stage: true, company: { select: { id: true, name: true } }, owner: { select: { id: true, firstName: true, lastName: true } } },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'CREATED', entityType: 'Deal', entityId: deal.id, summary: `Created deal "${deal.name}" (${round2(deal.value).toLocaleString()})` });
    this.gateway?.emitToOrg(auth.organizationId, 'deal:updated', { id: deal.id, stageId: deal.stageId });
    return deal;
  }

  async updateDeal(auth: AuthContext, id: string, dto: UpdateDealDto) {
    const existing = await this.prisma.deal.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!existing) throw new NotFoundException('Deal not found');
    await this.assertDealRefs(auth, {
      companyId: dto.companyId ?? existing.companyId ?? undefined,
      primaryContactId: dto.primaryContactId,
      ownerId: dto.ownerId,
    });
    const updated = await this.prisma.deal.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.value !== undefined ? { value: round2(dto.value) } : {}),
        expectedCloseDate: dto.expectedCloseDate ? new Date(dto.expectedCloseDate) : existing.expectedCloseDate,
        lastActivityAt: new Date(),
      },
      include: { stage: true, company: { select: { id: true, name: true } }, owner: { select: { id: true, firstName: true, lastName: true } } },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'UPDATED', entityType: 'Deal', entityId: id, summary: `Updated deal "${updated.name}"` });
    this.gateway?.emitToOrg(auth.organizationId, 'deal:updated', { id, stageId: updated.stageId });
    return updated;
  }

  async moveStage(auth: AuthContext, id: string, dto: MoveStageDto) {
    const deal = await this.prisma.deal.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!deal) throw new NotFoundException('Deal not found');
    const targetStage = await this.prisma.pipelineStage.findFirst({
      where: { id: dto.stageId, pipelineId: deal.pipelineId },
    });
    if (!targetStage) throw new NotFoundException('Stage does not belong to this deal pipeline');

    const newStatus = targetStage.category === 'WON' ? 'WON' : targetStage.category === 'LOST' ? 'LOST' : 'OPEN';
    const updated = await this.prisma.deal.update({
      where: { id },
      data: {
        stageId: targetStage.id,
        probability: targetStage.probability,
        status: newStatus,
        // Keep won/lost timestamps consistent with the status that was just set.
        wonAt: newStatus === 'WON' ? deal.wonAt || new Date() : null,
        lostAt: newStatus === 'LOST' ? deal.lostAt || new Date() : null,
        sortOrder: dto.sortOrder ?? deal.sortOrder,
        lastActivityAt: new Date(),
      },
      include: { stage: true, company: { select: { id: true, name: true } }, owner: { select: { id: true, firstName: true, lastName: true } } },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'STAGE_CHANGED', entityType: 'Deal', entityId: id, summary: `Moved deal "${deal.name}" to ${targetStage.name}` });
    this.gateway?.emitToOrg(auth.organizationId, 'deal:updated', { id, stageId: targetStage.id });
    return updated;
  }

  async markWon(auth: AuthContext, id: string) {
    const deal = await this.prisma.deal.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { pipeline: { include: { stages: true } } },
    });
    if (!deal) throw new NotFoundException('Deal not found');
    const wonStage = deal.pipeline.stages.find((s) => s.category === 'WON');
    const updated = await this.prisma.deal.update({
      where: { id },
      data: { status: 'WON', stageId: wonStage?.id || deal.stageId, probability: 100, wonAt: deal.wonAt || new Date(), lostAt: null, lastActivityAt: new Date() },
      include: { stage: true },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'STAGE_CHANGED', entityType: 'Deal', entityId: id, summary: `Marked deal "${deal.name}" as WON (${round2(deal.value).toLocaleString()})` });
    this.gateway?.emitToOrg(auth.organizationId, 'deal:updated', { id, stageId: updated.stageId });
    return updated;
  }

  async markLost(auth: AuthContext, id: string, dto: LostDto) {
    const deal = await this.prisma.deal.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { pipeline: { include: { stages: true } } },
    });
    if (!deal) throw new NotFoundException('Deal not found');
    const lostStage = deal.pipeline.stages.find((s) => s.category === 'LOST');
    const updated = await this.prisma.deal.update({
      where: { id },
      data: { status: 'LOST', stageId: lostStage?.id || deal.stageId, probability: 0, lostAt: deal.lostAt || new Date(), lostReason: dto.reason || null, lastActivityAt: new Date() },
      include: { stage: true },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'STAGE_CHANGED', entityType: 'Deal', entityId: id, summary: `Marked deal "${deal.name}" as LOST${dto.reason ? `: ${dto.reason}` : ''}` });
    this.gateway?.emitToOrg(auth.organizationId, 'deal:updated', { id, stageId: updated.stageId });
    return updated;
  }

  async addNote(auth: AuthContext, id: string, dto: DealNoteDto) {
    const deal = await this.prisma.deal.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!deal) throw new NotFoundException('Deal not found');
    const note = await this.prisma.dealNote.create({
      data: {
        organizationId: auth.organizationId,
        dealId: id,
        authorId: auth.userId,
        authorName: `${auth.firstName} ${auth.lastName}`,
        content: dto.content.trim(),
      },
    });
    await this.prisma.deal.update({ where: { id }, data: { lastActivityAt: new Date() } });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'UPDATED', entityType: 'Deal', entityId: id, summary: `Added note on deal "${deal.name}"` });
    return note;
  }

  async removeDeal(auth: AuthContext, id: string) {
    const existing = await this.prisma.deal.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!existing) throw new NotFoundException('Deal not found');
    // Attachments go with the deal: stored objects first, then the rows.
    const removedFiles = await this.files.removeAllForDeal(auth.organizationId, id);
    await this.prisma.deal.delete({ where: { id } });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'DELETED', entityType: 'Deal', entityId: id, summary: `Deleted deal "${existing.name}" (${removedFiles} attachment(s) removed)` });
    this.gateway?.emitToOrg(auth.organizationId, 'deal:deleted', { id });
    return { ok: true };
  }

  async exportCsv(auth: AuthContext, res: Response) {
    const rows = await this.prisma.deal.findMany({
      where: { organizationId: auth.organizationId },
      include: { stage: true, company: true, owner: true },
      take: 5000,
    });
    const csv = toCsv(
      ['Deal Name', 'Company', 'Stage', 'Value', 'Probability', 'Status', 'Priority', 'Owner'],
      rows.map((r) => [r.name, r.company?.name || '', r.stage.name, toNum(r.value), r.probability, r.status, r.priority, r.owner ? `${r.owner.firstName} ${r.owner.lastName}` : '']),
    );
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'EXPORTED', entityType: 'Deal', summary: `Exported ${rows.length} deals as CSV` });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="zentrix-deals.csv"');
    res.send(csv);
  }
}

@ApiTags('Pipelines & Deals')
@Controller()
export class PipelinesController {
  constructor(private readonly svc: PipelinesService) {}

  @Get('pipelines') @RequirePermissions('deals.view') listPipelines(@CurrentAuth() auth: AuthContext) { return this.svc.listPipelines(auth); }
  @Get('deals') @RequirePermissions('deals.view') listDeals(@CurrentAuth() auth: AuthContext, @Query() q: Record<string, string>) { return this.svc.listDeals(auth, q); }
  @Get('deals/export') @RequirePermissions('deals.export') export(@CurrentAuth() auth: AuthContext, @Res() res: Response) { return this.svc.exportCsv(auth, res); }
  @Get('deals/:id') @RequirePermissions('deals.view') getDeal(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.getDeal(auth, id); }
  @Post('deals') @RequirePermissions('deals.create') createDeal(@CurrentAuth() auth: AuthContext, @Body() dto: DealDto) { return this.svc.createDeal(auth, dto); }
  @Patch('deals/:id') @RequirePermissions('deals.update') updateDeal(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: UpdateDealDto) { return this.svc.updateDeal(auth, id, dto); }
  @Post('deals/:id/move-stage') @RequirePermissions('deals.move_stage') moveStage(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: MoveStageDto) { return this.svc.moveStage(auth, id, dto); }
  @Post('deals/:id/mark-won') @RequirePermissions('deals.move_stage') markWon(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.markWon(auth, id); }
  @Post('deals/:id/mark-lost') @RequirePermissions('deals.move_stage') markLost(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: LostDto) { return this.svc.markLost(auth, id, dto); }
  @Post('deals/:id/notes') @RequirePermissions('deals.update') addNote(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: DealNoteDto) { return this.svc.addNote(auth, id, dto); }
  @Delete('deals/:id') @RequirePermissions('deals.delete') removeDeal(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.removeDeal(auth, id); }
}

@Module({ imports: [FilesModule], controllers: [PipelinesController], providers: [PipelinesService] })
export class PipelinesModule {}
