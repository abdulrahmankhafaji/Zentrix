import {
  Controller, Get, Post, Patch, Delete, Param, Query, Body, Module, Injectable, NotFoundException, BadRequestException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsString, IsOptional, IsInt, MaxLength, IsIn, IsDateString, Min, Max } from 'class-validator';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { parsePagination } from '../../common/utils/security.util';
import { ciContains } from '../../common/utils/prisma.util';
import { TenantRefsService } from '../../common/services/tenant-refs.service';

const TASK_STATUSES = ['NOT_STARTED', 'PENDING', 'IN_PROGRESS', 'COMPLETED', 'OVERDUE'] as const;
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;
const TASK_TYPES = ['CALL', 'EMAIL', 'MEETING', 'REVIEW', 'FINANCE', 'FOLLOW_UP'] as const;
const REPEAT_OPTIONS = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'] as const;
const EVENT_TYPES = ['MEETING', 'DEMO', 'CALL', 'REMINDER', 'DEADLINE'] as const;

class TaskDto {
  @IsString() @MaxLength(200) title: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @IsOptional() @IsIn(TASK_TYPES as unknown as string[]) type?: string;
  @IsOptional() @IsDateString() dueAt?: string;
  @IsOptional() @IsIn(PRIORITIES as unknown as string[]) priority?: string;
  @IsOptional() @IsIn(TASK_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsString() assigneeId?: string;
  @IsOptional() @IsString() @MaxLength(200) relatedLabel?: string;
  @IsOptional() @IsString() relatedLeadId?: string;
  @IsOptional() @IsString() relatedDealId?: string;
  @IsOptional() @IsString() relatedContactId?: string;
  @IsOptional() @IsIn(REPEAT_OPTIONS as unknown as string[]) repeatOption?: string;
}

class UpdateTaskDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @IsOptional() @IsDateString() dueAt?: string;
  @IsOptional() @IsIn(PRIORITIES as unknown as string[]) priority?: string;
  @IsOptional() @IsIn(TASK_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsString() assigneeId?: string;
  @IsOptional() @IsString() @MaxLength(200) relatedLabel?: string;
  @IsOptional() @IsString() relatedLeadId?: string;
  @IsOptional() @IsString() relatedDealId?: string;
  @IsOptional() @IsString() relatedContactId?: string;
}

class EventDto {
  @IsString() @MaxLength(200) title: string;
  @IsOptional() @IsString() @MaxLength(4000) description?: string;
  @IsDateString() startAt: string;
  @IsDateString() endAt: string;
  @IsOptional() @IsIn(EVENT_TYPES as unknown as string[]) eventType?: string;
  @IsOptional() @IsString() @MaxLength(500) attendees?: string;
  @IsOptional() @IsString() @MaxLength(20) color?: string;
  @IsOptional() @IsInt() @Min(0) @Max(10080) reminderMin?: number;
  @IsOptional() @IsString() relatedDealId?: string;
  @IsOptional() @IsString() relatedContactId?: string;
}

/** A task is overdue when it has a due date in the past and is not completed. */
function isOverdue(task: { dueAt: Date | null; status: string }): boolean {
  return Boolean(task.dueAt && task.dueAt.getTime() < Date.now() && task.status !== 'COMPLETED');
}

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly refs: TenantRefsService,
  ) {}

  async listTasks(auth: AuthContext, q: Record<string, string>) {
    const { page, limit, skip } = parsePagination(q);
    const where: any = { organizationId: auth.organizationId };
    if (q.priority && q.priority !== 'ALL') where.priority = q.priority;
    if (q.status && q.status !== 'ALL') {
      if (q.status === 'OVERDUE') {
        where.dueAt = { lt: new Date() };
        where.status = { not: 'COMPLETED' };
      } else {
        where.status = q.status;
      }
    }
    if (q.search?.trim()) {
      const s = q.search.trim();
      where.OR = [{ title: ciContains(s) }, { relatedLabel: ciContains(s) }];
    }
    const overdueWhere = { organizationId: auth.organizationId, dueAt: { lt: new Date() }, status: { not: 'COMPLETED' } };

    const [rows, total, allTasks, completed, pending, overdue] = await Promise.all([
      this.prisma.task.findMany({
        where,
        include: { assignee: { select: { id: true, firstName: true, lastName: true } } },
        orderBy: [{ status: 'asc' }, { dueAt: 'asc' }],
        skip, take: limit,
      }),
      this.prisma.task.count({ where }),
      this.prisma.task.count({ where: { organizationId: auth.organizationId } }),
      this.prisma.task.count({ where: { organizationId: auth.organizationId, status: 'COMPLETED' } }),
      this.prisma.task.count({ where: { organizationId: auth.organizationId, status: { in: ['PENDING', 'IN_PROGRESS', 'NOT_STARTED'] } } }),
      this.prisma.task.count({ where: overdueWhere }),
    ]);
    return {
      data: rows.map((t) => ({ ...t, isOverdue: isOverdue(t) })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        metrics: { totalTasks: allTasks, completed, pending, overdue },
      },
    };
  }

  private async assertTaskRefs(auth: AuthContext, dto: { assigneeId?: string; relatedLeadId?: string; relatedDealId?: string; relatedContactId?: string }) {
    await this.refs.assertRefs(auth.organizationId, [
      { kind: 'user', id: dto.assigneeId },
      { kind: 'lead', id: dto.relatedLeadId },
      { kind: 'deal', id: dto.relatedDealId },
      { kind: 'contact', id: dto.relatedContactId },
    ]);
  }

  async createTask(auth: AuthContext, dto: TaskDto) {
    await this.assertTaskRefs(auth, dto);
    const task = await this.prisma.task.create({
      data: {
        organizationId: auth.organizationId,
        workspaceId: auth.workspaceId,
        title: dto.title,
        description: dto.description,
        type: dto.type || 'CALL',
        dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
        priority: dto.priority || 'MEDIUM',
        status: dto.status || 'PENDING',
        assigneeId: dto.assigneeId || auth.userId,
        createdById: auth.userId,
        relatedLabel: dto.relatedLabel,
        relatedLeadId: dto.relatedLeadId || null,
        relatedDealId: dto.relatedDealId || null,
        relatedContactId: dto.relatedContactId || null,
        repeatOption: dto.repeatOption || 'NONE',
        completedAt: dto.status === 'COMPLETED' ? new Date() : null,
      },
      include: { assignee: { select: { id: true, firstName: true, lastName: true } } },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'CREATED', entityType: 'Task', entityId: task.id, summary: `Created task "${task.title}"` });
    return task;
  }

  async updateTask(auth: AuthContext, id: string, dto: UpdateTaskDto) {
    const existing = await this.prisma.task.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!existing) throw new NotFoundException('Task not found');
    await this.assertTaskRefs(auth, dto);
    const statusChanged = dto.status !== undefined && dto.status !== existing.status;
    const task = await this.prisma.task.update({
      where: { id },
      data: {
        ...dto,
        dueAt: dto.dueAt ? new Date(dto.dueAt) : existing.dueAt,
        completedAt:
          dto.status === 'COMPLETED'
            ? existing.completedAt || new Date()
            : dto.status && dto.status !== 'COMPLETED'
            ? null
            : existing.completedAt,
      },
      include: { assignee: { select: { id: true, firstName: true, lastName: true } } },
    });
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'UPDATED',
      entityType: 'Task',
      entityId: id,
      summary: statusChanged ? `Task "${task.title}" moved to ${task.status}` : `Updated task "${task.title}"`,
    });
    return task;
  }

  async completeTask(auth: AuthContext, id: string) {
    const existing = await this.prisma.task.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!existing) throw new NotFoundException('Task not found');
    const isCompleted = existing.status === 'COMPLETED';
    const updated = await this.prisma.task.update({
      where: { id },
      data: { status: isCompleted ? 'PENDING' : 'COMPLETED', completedAt: isCompleted ? null : new Date() },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'UPDATED', entityType: 'Task', entityId: id, summary: `${isCompleted ? 'Reopened' : 'Completed'} task "${existing.title}"` });
    return updated;
  }

  async removeTask(auth: AuthContext, id: string) {
    const existing = await this.prisma.task.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!existing) throw new NotFoundException('Task not found');
    await this.prisma.task.delete({ where: { id } });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'DELETED', entityType: 'Task', entityId: id, summary: `Deleted task "${existing.title}"` });
    return { ok: true };
  }

  listEvents(auth: AuthContext) {
    return this.prisma.calendarEvent.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: { startAt: 'asc' },
      take: 500,
    });
  }

  async createEvent(auth: AuthContext, dto: EventDto) {
    const startAt = new Date(dto.startAt);
    const endAt = new Date(dto.endAt);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
      throw new BadRequestException('startAt and endAt must be valid ISO dates');
    }
    if (endAt.getTime() <= startAt.getTime()) {
      throw new BadRequestException('endAt must be after startAt');
    }
    await this.refs.assertRefs(auth.organizationId, [
      { kind: 'deal', id: dto.relatedDealId },
      { kind: 'contact', id: dto.relatedContactId },
    ]);
    const colorMap: Record<string, string> = {
      DEMO: '#059669',
      MEETING: '#3B82F6',
      CALL: '#8B5CF6',
      REMINDER: '#F59E0B',
      DEADLINE: '#F43F5E',
    };
    const event = await this.prisma.calendarEvent.create({
      data: {
        organizationId: auth.organizationId,
        workspaceId: auth.workspaceId,
        title: dto.title,
        description: dto.description,
        startAt,
        endAt,
        eventType: dto.eventType || 'MEETING',
        attendees: dto.attendees,
        color: dto.color || colorMap[dto.eventType || 'MEETING'] || '#059669',
        reminderMin: dto.reminderMin ?? 15,
        relatedDealId: dto.relatedDealId || null,
        relatedContactId: dto.relatedContactId || null,
        createdById: auth.userId,
      },
    });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'CREATED', entityType: 'CalendarEvent', entityId: event.id, summary: `Created calendar event "${event.title}"` });
    return event;
  }

  async removeEvent(auth: AuthContext, id: string) {
    const existing = await this.prisma.calendarEvent.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!existing) throw new NotFoundException('Event not found');
    await this.prisma.calendarEvent.delete({ where: { id } });
    await this.audit.log({ organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`, action: 'DELETED', entityType: 'CalendarEvent', entityId: id, summary: `Deleted calendar event "${existing.title}"` });
    return { ok: true };
  }
}

@ApiTags('Tasks & Calendar')
@Controller()
export class TasksController {
  constructor(private readonly svc: TasksService) {}
  @Get('tasks') @RequirePermissions('tasks.view') listTasks(@CurrentAuth() auth: AuthContext, @Query() q: Record<string, string>) { return this.svc.listTasks(auth, q); }
  @Post('tasks') @RequirePermissions('tasks.create') createTask(@CurrentAuth() auth: AuthContext, @Body() dto: TaskDto) { return this.svc.createTask(auth, dto); }
  @Patch('tasks/:id') @RequirePermissions('tasks.update') updateTask(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Body() dto: UpdateTaskDto) { return this.svc.updateTask(auth, id, dto); }
  @Post('tasks/:id/complete') @RequirePermissions('tasks.complete') completeTask(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.completeTask(auth, id); }
  @Delete('tasks/:id') @RequirePermissions('tasks.delete') removeTask(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.removeTask(auth, id); }
  @Get('calendar/events') @RequirePermissions('calendar.view') listEvents(@CurrentAuth() auth: AuthContext) { return this.svc.listEvents(auth); }
  @Post('calendar/events') @RequirePermissions('calendar.create') createEvent(@CurrentAuth() auth: AuthContext, @Body() dto: EventDto) { return this.svc.createEvent(auth, dto); }
  @Delete('calendar/events/:id') @RequirePermissions('calendar.delete') removeEvent(@CurrentAuth() auth: AuthContext, @Param('id') id: string) { return this.svc.removeEvent(auth, id); }
}

@Module({ controllers: [TasksController], providers: [TasksService] })
export class TasksModule {}
